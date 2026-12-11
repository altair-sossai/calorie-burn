# 4. Bluetooth e a Keiser

[← Domínio](03-dominio.md) · [Índice](README.md) · [Próxima: Estado →](05-estado-e-persistencia.md)

## Como a Keiser M3 fala

A M3 **não pareia**: ela fica transmitindo **anúncios BLE** (broadcast) várias vezes por segundo, com os dados no campo *manufacturer data* identificado pelo company id **`0x0102`**. Qualquer um por perto pode ouvir — por isso o app vê todas as bikes da academia e você escolhe a sua pelo número.

## O pacote de 17 bytes (`ble/keiser.ts` → `parseKeiser`)

| Byte | Campo | Tipo | Observação |
|---|---|---|---|
| 0–1 | (versão) | — | não usado |
| 2 | tipo | uint8 | `0` = tempo real; outros valores são ignorados |
| 3 | id | uint8 | número da bike no console ("Bike 7") |
| 4–5 | rpm | uint16 LE | ÷ 10 |
| 6–7 | FC | uint16 LE | ÷ 10 |
| 8–9 | watts | uint16 LE | |
| 10–11 | kcal | uint16 LE | acumulada |
| 12 / 13 | min / seg | uint8 | tempo no console |
| 14–15 | distância | uint16 LE | bits 0–14 ÷ 10; bit 15 = km (1) ou mi (0) |
| 16 | marcha | uint8 | |

*LE = little-endian*: `getUint16(4, true)`.

### Cada navegador entrega de um jeito (`manufacturerPayload`)

- Chrome: `ev.manufacturerData` é um `Map` → `.get(0x0102)`.
- Bluefy/iOS: pode vir objeto indexado, `DataView` ou `ArrayBuffer` direto.
- Alguns "bridges" incluem os 2 bytes do company id antes do payload (19 bytes começando com `0x0102`) → o código pula esses 2.

Os testes em `keiser.test.ts` cobrem cada variação — são a melhor documentação disso.

## `BluetoothController` (`ble/bluetooth.ts`)

A API Web Bluetooth não tem tipos no TypeScript, então o arquivo declara os tipos mínimos (`BleDevice`, `BluetoothApi`, `LeScan`). O controlador recebe tudo por injeção:

```ts
new BluetoothController({ bluetooth: () => navigator.bluetooth, now, isHidden, onReading, onChange })
```

### Buscar (`startScan`) — dois caminhos

```mermaid
flowchart TD
  A[startScan] --> B{navigator.bluetooth?}
  B -- não --> U[unsupported → aviso 'use Bluefy/Chrome']
  B -- sim --> C{requestLEScan existe?}
  C -- sim: Chrome com flag --> D[varredura contínua de todas as Keiser<br/>scanMode = 'all']
  C -- não: Bluefy/iOS --> E[requestDevice namePrefix 'M3'<br/>+ optionalManufacturerData]
  E -- TypeError/NotSupported --> F[tenta de novo sem optionalManufacturerData]
  E -- NotFoundError --> X[cancelled: usuário fechou o seletor]
  E -- ok --> G[watchAdvertisements no device<br/>scanMode = 'device']
  F --> G
```

O resultado volta como `ScanResult` (`unsupported`, `cancelled`, `started`, `error`) e o `runtime.scan()` transforma em aviso na tela (`store.showNoBle()` / `store.bleError()`).

### Reconexão (`resume`)

No iPhone, travar a tela, ir pro background ou dar refresh **para a escuta sem avisar**. Estratégia:

- `resume(force)` junta as bikes já ouvidas + as que o navegador lembra (`bluetooth.getDevices()`) e **reinicia** `watchAdvertisements` em cada uma (aborta a anterior com `AbortController`, tira e põe o listener — sem duplicar).
- Chamado com `force = true` ao abrir a página e ao voltar pra tela; com `force = false` a cada tick sem sinal, respeitando `RESUME_MS` (10 s) entre tentativas.
- Não faz nada com a página escondida.
- `release()` no `pagehide`: libera a escuta pra página nova (após refresh) conseguir assumir a bike.

## Sinal: 4 s e 20 s

Cada leitura da bike escolhida grava `live.lastSeen = now`. O store deriva:

```
sem leitura há:  0s ─────── 4s ──────────────────────── 20s ──────────────▶
hasBike()        ██████████│
retomada auto.              │ tenta reconectar (no máx. a cada 10 s) ───────▶
showBike()       ███████████████████████████████████████│
painel           valores normais                          │ "–", sem sinal, Reconectar
```

- `hasBike()` — leitura há menos de **4 s** (`STALE_MS`). Abaixo disso, `needsReconnect()` fica verdadeiro e o runtime chama `ble.resume(false)`.
- `showBike()` — leitura há menos de **20 s** (`HOLD_MS`). O painel usa este: rpm, watts e %FTP continuam com o último valor; depois viram "–", a zona some e aparecem "sem sinal" e "Reconectar bike".
- A **kcal nunca some** (é acumulada).

## Filtro de glitch da kcal

Em `store.ingest`: se a leitura vier **zerada ou menor** que a anterior, mantém a anterior (`guardKcal`). Exceção: logo depois de um refresh (`kcalRestored`), a primeira leitura real **substitui** sem filtro — a bike pode ter sido reiniciada e a kcal salva não vale mais.

## Batimentos do relógio (`ble/heart.ts`)

O relógio (Xiaomi Smart Band 10 ou qualquer outro com o serviço padrão) **não** funciona como a Keiser: em vez de ouvir anúncios, o app **conecta** (GATT), acha o serviço `0x180D` (*Heart Rate*) e assina a característica `0x2A37` (*Heart Rate Measurement*). No pacote (`parseHeartRate`):

| Byte | Campo |
|---|---|
| 0 | flags: bit 0 = bpm em 16 bits; bit 2 = o sensor sabe se está na pele; bit 1 = está |
| 1 (ou 1–2, LE) | bpm (`0` = sem leitura) |

`HeartMonitor` (status `idle` → `connecting` → `connected`):

- `pair(all)` abre o seletor; o relógio só é guardado (`store.setHeart` → `ritmoQueimaRelogio`) se conectou e tem o serviço.
  - **Filtro da busca** (`deps.filter` ← `store.heartFilter`, salvo em `ritmoQueimaRelogioFiltro`, editável na tela do relógio): com ele, o seletor lista só `namePrefix: filtro` — o seu relógio, entre os da academia. Vazio: quem anuncia `0x180D` ou se chama Xiaomi. Se o navegador recusar o filtro por nome (`TypeError`/`NotSupportedError`), tenta de novo com o geral. `all` ignora o filtro. Parear um relógio novo que o filtro não pegaria troca o filtro pelo nome dele.
  - Antes de abrir o seletor, **solta a conexão** (ou a tentativa pendurada) com o relógio: conectado, ele para de se anunciar e não aparece na lista. Com o seletor aberto (`choosing`), `resume` não reconecta, e uma tentativa antiga que termine nessa hora é desconectada.
  - Avisa `onChoosing(true/false)`: o runtime **pausa a escuta da bike** (`ble.pause()` / `ble.unpause()`) enquanto o seletor está aberto, porque no iPhone as duas buscas juntas podem atrapalhar o seletor. Pausada, `resume` da bike não faz nada; o painel segura a última leitura por 20 s.
- `resume(force)` é chamado junto do `resume` das bikes: reconecta se caiu (no máx. a cada 10 s), se a tentativa ficou pendurada (20 s) ou se está conectado mas mudo (20 s). Depois de um refresh usa `getDevices()`, onde o navegador suporta.
- Cada tentativa tem um número (`attempt`): a resposta atrasada de uma tentativa antiga é ignorada.
- `release()` no `pagehide` solta o relógio pra página nova conectar; `forget()` remove.

No estado: `store.heart` (pareado), `store.heartLive` (última leitura) e `store.bpm()`, que segura o valor por `HOLD_MS` (20 s). A escuta das bikes ignora o relógio (`isBike` em `bluetooth.ts`).

### Perfil, cores e tendência (`domain/heartRate.ts`)

- `estimateHrMax`: Tanaka (homens) ou Gulati (mulheres); `hrMaxOf` usa a FC máxima medida, se houver.
- `hrLevel(%)`: 1 azul < 70%, 2 amarelo < 80%, 3 laranja < 90%, 4 vermelho. `hrAlert(%, ligado)`: liga em 95%, desliga abaixo de 92% (histerese).
- `hrTrend(leituras, agora)`: inclinação por mínimos quadrados das leituras dos últimos 20 s; ±6 bpm/min separa subindo/descendo de estável. Precisa de 5 leituras cobrindo 8 s.
- No store: `profile` (`ritmoQueimaPerfil`), `hrView()` (bpm, %, faixa, tendência) e `heartAlert()`. O runtime vibra (`navigator.vibrate`) quando o aviso liga.

## Bike simulada (`ble/simulator.ts`)

`SIM_ID = -1`. A cada tick, `simStep` gera uma leitura: giro oscilando 64–84 rpm (`74 + sin(now/3000)×10`), watts = `rpm × 2,3 + marcha × 4`, kcal subindo devagar. Passa pelo mesmo `ingest` das bikes reais — por isso serve pra testar o app inteiro sem Bluetooth.

## Exercícios

1. Monte à mão os bytes de um pacote com 85,5 rpm, 200 W e 312 kcal (dica: `keiserPacket` em `src/testing/helpers.ts`).
2. Por que `watchDevice` chama `removeEventListener` antes de `addEventListener`? O que o teste "reiniciar não duplica o listener" verifica?
3. Mude `HOLD_MS` para 10 s. Quais testes quebram? (Página 9 tem a receita.)
