import { expect, test } from './fixtures';

test.describe('batimentos pelo relógio', () => {
  test('sem relógio pareado o painel não mostra batimentos', async ({ app }) => {
    await app.open();
    await expect(app.$('heartRow')).toContainText('Parear relógio');
    await app.startWithSim();
    await expect(app.$('heartBox')).toHaveCount(0);
    await expect(app.$('rpm')).not.toHaveText('–');
  });

  test('parear na tela Configurar e ver os batimentos em cima do giro', async ({ app, page }) => {
    await app.open();
    await app.$('heartRow').click();
    await expect(app.$('heartSteps')).toContainText('Compartilhar FC');
    await app.$('heartPair').click();
    await expect(app.$('heartStatus')).toHaveText('sem leitura');
    await app.heart(118);
    await expect(app.$('heartBpm')).toHaveText('118');
    await expect(app.$('heartStatus')).toHaveText('118 bpm');
    await expect(app.$('heartSteps')).toHaveCount(0);
    await app.$('heartClose').click();
    await expect(app.$('heartRow')).toContainText('Xiaomi Smart Band 10 7E84');
    await expect(app.$('heartRowStatus')).toHaveText('118 bpm');

    await app.startWithSim();
    await app.heart(141);
    await expect(app.$('bpm')).toHaveText('141');
    const [heart, rpm] = await Promise.all([app.$('heartBox').boundingBox(), page.getByTestId('rpm-box').boundingBox()]);
    expect(heart!.y + heart!.height).toBeLessThanOrEqual(rpm!.y + 0.5);
  });

  test('sem leitura: segura por 20 s e depois mostra traço', async ({ app }) => {
    await app.open();
    await app.pairWatch();
    await app.heart(130);
    await app.startWithSim();
    await expect(app.$('bpm')).toHaveText('130');
    await app.advance(15_000);
    await app.tick();
    await expect(app.$('bpm')).toHaveText('130');
    await app.advance(6_000);
    await expect(app.$('bpm')).toHaveText('–');
  });

  test('relógio caiu no meio da aula: reconecta sozinho', async ({ app, page }) => {
    await app.open();
    await app.pairWatch();
    await app.startWithSim();
    await page.evaluate(() => (window as unknown as { __bandDrop: () => void }).__bandDrop());
    await app.advance(10_000);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __watchConnects: number }).__watchConnects)).toBe(2);
    await app.heart(125);
    await expect(app.$('bpm')).toHaveText('125');
  });

  test('refresh no meio da aula: volta a ouvir sem abrir o seletor', async ({ app }) => {
    await app.open();
    await app.pairWatch();
    await app.startWithSim();
    await app.reload();
    await expect(app.$('bpm')).toHaveText('–');
    await app.heart(133);
    await expect(app.$('bpm')).toHaveText('133');
  });

  test('tocar nos batimentos abre a tela do relógio; erro ao reconectar aparece nela', async ({ app, page }) => {
    await app.open();
    await app.pairWatch();
    await app.startWithSim();
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__watchFails = true; });
    await page.evaluate(() => (window as unknown as { __bandDrop: () => void }).__bandDrop());
    await app.$('heartBox').click();
    await expect(app.$('heartStatus')).toHaveText('desconectado');
    await app.$('heartReconnect').click();
    await expect(app.$('heartNotice')).toContainText('Falhou ao conectar (NetworkError)');
    await expect(app.$('heartNotice')).toContainText('Relógio fora de alcance');
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__watchFails = false; });
    await app.$('heartReconnect').click();
    await expect(app.$('heartNotice')).toHaveCount(0);
    await app.heart(127);
    await expect(app.$('heartBpm')).toHaveText('127');
    await page.keyboard.press('Escape');
    await expect(app.$('heartModal')).toHaveCount(0);
  });

  test('remover pela aba Bike durante a aula', async ({ app }) => {
    await app.open();
    await app.pairWatch();
    await app.startWithSim();
    await app.menu('bikes');
    await app.$('heartRow').click();
    await app.$('heartForget').click();
    await expect(app.$('heartPair')).toBeVisible();
    await app.$('heartClose').click();
    await app.$('backLive').click();
    await expect(app.$('heartBox')).toHaveCount(0);
    await app.reload();
    await expect(app.$('heartBox')).toHaveCount(0);
  });

  test('"mostrar todos" abre o seletor sem filtro', async ({ app, page }) => {
    await app.open();
    await app.$('heartRow').click();
    await app.$('heartPairAll').click();
    await expect(app.$('heartName')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __lastRequest: unknown }).__lastRequest)).toEqual({ acceptAllDevices: true, optionalServices: ['0000180d-0000-1000-8000-00805f9b34fb'] });
  });

  test('filtro da busca: configurável, usado no seletor e preenchido com o relógio pareado', async ({ app, page }) => {
    const lastRequest = () => page.evaluate(() => (window as unknown as { __lastRequest: unknown }).__lastRequest);
    await app.open();
    await app.$('heartRow').click();
    await expect(app.$('heartFilter')).toHaveValue('');
    await app.$('heartFilter').fill('Xiaomi Smart Band 10');
    await app.$('heartFilter').blur();
    await app.$('heartPair').click();
    await expect(app.$('heartName')).toHaveText('Xiaomi Smart Band 10 7E84');
    expect(await lastRequest()).toEqual({ filters: [{ namePrefix: 'Xiaomi Smart Band 10' }], optionalServices: ['0000180d-0000-1000-8000-00805f9b34fb'] });
    await expect(app.$('heartFilter')).toHaveCount(0); // conectado: não precisa buscar

    // sem filtro, o relógio pareado vira o filtro; aparece de novo quando cai, junto com "mostrar todos"
    await app.$('heartForget').click();
    await app.$('heartFilter').fill('');
    await app.$('heartFilter').blur();
    await app.$('heartPair').click();
    await page.evaluate(() => (window as unknown as { __bandDrop(): void }).__bandDrop());
    await expect(app.$('heartFilter')).toHaveValue('Xiaomi Smart Band 10 7E84');
    await expect(app.$('heartPairAll')).toBeVisible();
    await app.reload(); // reconecta sozinho; caindo de novo, o filtro salvo continua lá
    await app.$('heartRow').click();
    await expect(app.$('heartStatus')).toHaveText('sem leitura');
    await page.evaluate(() => (window as unknown as { __bandDrop(): void }).__bandDrop());
    await expect(app.$('heartFilter')).toHaveValue('Xiaomi Smart Band 10 7E84');
  });

  test('com FTP 0 os batimentos ficam ao lado do giro', async ({ app, page }) => {
    await app.open();
    await app.$('ftp').fill('0');
    await app.pairWatch();
    await app.startWithSim();
    const [heart, rpm] = await Promise.all([app.$('heartBox').boundingBox(), page.getByTestId('rpm-box').boundingBox()]);
    expect(heart!.x + heart!.width).toBeLessThanOrEqual(rpm!.x);
  });
});

test.describe('batimentos sem Web Bluetooth', () => {
  test.use({ ble: 'none' });
  test('explica como usar', async ({ app }) => {
    await app.open();
    await app.$('heartRow').click();
    await app.$('heartPair').click();
    await expect(app.$('heartNotice')).toContainText('Bluefy');
  });
});

test.describe('perfil e FC máxima', () => {
  /** perfil pela linha da tela Configurar: homem de 40 anos = FC máx. 180 */
  async function fillProfile(app: import('./fixtures').AppDriver) {
    await app.$('profileRow').click();
    await app.$('profile-sex-m').click();
    await app.$('profile-age').fill('40');
    await app.$('profile-weight').fill('80');
    await app.$('profile-height').fill('178');
    await expect(app.$('profileMax')).toHaveText('180');
    await app.$('profileSave').click();
    await expect(app.$('profileModal')).toHaveCount(0);
  }

  test('a tela calcula a FC máxima e mostra as faixas', async ({ app }) => {
    await app.open();
    await expect(app.$('profileRow')).toContainText('Preencher perfil');
    await app.$('profileRow').click();
    await expect(app.$('profileSave')).toBeDisabled();
    await app.$('profile-age').fill('40');
    await expect(app.$('profileMax')).toHaveText('180'); // Tanaka
    await expect(app.$('profileLevels')).toContainText('até 125');
    await expect(app.$('profileLevels')).toContainText('162+');
    await expect(app.$('profileResult')).toContainText('171 bpm');
    await app.$('profile-sex-f').click();
    await expect(app.$('profileMax')).toHaveText('171'); // Gulati
    await app.$('profile-hrMax').fill('190'); // medida vale mais que a estimativa
    await expect(app.$('profileMax')).toHaveText('190');
    await app.$('profile-age').fill('5'); // fora do limite
    await expect(app.$('profileSave')).toBeDisabled();
    await app.$('profile-age').fill('40');
    await app.$('profileSave').click();
    await expect(app.$('profileRow')).toContainText('Mulher, 40 anos');
    await expect(app.$('profileRowMax')).toHaveText('máx 190');
    await app.reload();
    await expect(app.$('profileRowMax')).toHaveText('máx 190');
  });

  test('a cor e a setinha mudam com os batimentos; perto da máxima, aviso', async ({ app }) => {
    await app.open();
    await fillProfile(app);
    await app.pairWatch();
    await app.startWithSim();
    await app.heart(118);
    await expect(app.$('heartBox')).toHaveAttribute('data-hr', '1');
    await expect(app.$('bpmUnit')).toHaveText('66% máx');
    await expect(app.$('bpm')).toHaveCSS('color', 'rgb(56, 189, 248)'); // azul
    // subindo: uma leitura por segundo
    for (let i = 1; i <= 10; i++) {
      await app.advance(1000);
      await app.heart(118 + i * 4);
    }
    await expect(app.$('hrTrend')).toHaveAttribute('data-trend', 'up');
    await expect(app.$('heartBox')).toHaveAttribute('data-hr', '3'); // 158 = 88%: laranja
    await app.advance(1000);
    await app.heart(172);
    await expect(app.$('hrAlert')).toContainText('Atenção: 172 bpm');
    await expect(app.$('hrAlert')).toContainText('96%');
    await expect(app.$('heartBox')).toHaveAttribute('data-hr', '4');
    await app.menu('ftp'); // não bloqueia o resto
    await app.$('ftpCancel').click();
    // descansando
    for (let i = 1; i <= 10; i++) {
      await app.advance(1000);
      await app.heart(172 - i * 4);
    }
    await expect(app.$('hrAlert')).toHaveCount(0);
    await expect(app.$('hrTrend')).toHaveAttribute('data-trend', 'down');
    for (let i = 1; i <= 21; i++) {
      await app.advance(1000);
      await app.heart(132 + (i % 2));
    }
    await expect(app.$('hrTrend')).toHaveAttribute('data-trend', 'flat');
  });

  test('tocar no aviso esconde até a próxima vez', async ({ app }) => {
    await app.open();
    await fillProfile(app);
    await app.pairWatch();
    await app.startWithSim();
    await app.heart(175);
    await app.$('hrAlert').click();
    await expect(app.$('hrAlert')).toHaveCount(0);
    await app.heart(176);
    await app.tick();
    await expect(app.$('hrAlert')).toHaveCount(0);
    await app.heart(160); // 89%: desligou
    await app.heart(175);
    await expect(app.$('hrAlert')).toBeVisible();
  });

  test('sem perfil, a tela do relógio convida a preencher', async ({ app }) => {
    await app.open();
    await app.pairWatch();
    await app.$('heartRow').click();
    await app.heart(130);
    await expect(app.$('heartProfile')).toContainText('Preencha o perfil');
    await app.$('heartProfile').click();
    await expect(app.$('profileModal')).toBeVisible();
  });
});
