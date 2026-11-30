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
    await app.$('navBikes').click();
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
