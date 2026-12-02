import { expect, test } from './fixtures';

// aqui com as animações ligadas, como no celular
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

for (const width of [320, 360, 375, 390, 420]) {
  test(`layout em ${width}px`, async ({ app, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await app.open();
    const noHorizontalScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const inside = async (sel: string, container: string) => {
      const [a, b] = await Promise.all([page.locator(sel).boundingBox(), page.locator(container).boundingBox()]);
      return a!.x >= b!.x - 0.5 && a!.x + a!.width <= b!.x + b!.width + 0.5;
    };

    expect(await noHorizontalScroll()).toBe(true);
    expect(await inside('[data-testid="nav"]', '[data-testid="phone"]')).toBe(true);
    // no celular o app ocupa a tela inteira (sem margem em volta do cartão)
    const phone = (await page.getByTestId('phone').boundingBox())!;
    expect([phone.x, phone.y, phone.width, phone.height]).toEqual([0, 0, width, 800]);

    // a tela de batimentos cabe no cartão, antes e depois de parear
    await app.$('heartRow').click();
    expect(await inside('#heartModal', '[data-testid="phone"]')).toBe(true);
    await app.$('heartPair').click();
    await expect(app.$('heartName')).toBeVisible();
    expect(await inside('#heartName', '#heartModal')).toBe(true);
    expect(await inside('#heartStatus', '#heartModal')).toBe(true);
    expect(await noHorizontalScroll()).toBe(true);
    await app.$('heartClose').click();

    // o relógio (modal) cabe no cartão
    await page.locator('#bikeList').getByTestId('bike-select').filter({ hasText: 'Bike simulada' }).click();
    await app.$('startBtn').click();
    expect(await inside('#clockModal', '[data-testid="phone"]')).toBe(true);
    expect(await noHorizontalScroll()).toBe(true);
    await app.$('clockPlay').click();

    await app.setClock('12:34');
    await expect(app.$('zone')).toBeVisible();
    expect(await noHorizontalScroll()).toBe(true);
    expect(await inside('[data-testid="nav"]', '[data-testid="phone"]')).toBe(true);
    // a linha de cima do painel (bike, tempo, zona) cabe no cartão
    expect(await inside('[data-testid="panel-status"]', '#bikepanel')).toBe(true);
    expect(await inside('#classTime', '#bikepanel')).toBe(true);
    // os batimentos (3 dígitos, com a setinha) ficam em cima do giro, dentro do painel e sem encostar no velocímetro
    for (let i = 0; i < 8; i++) {
      await app.advance(1500);
      await app.heart(160 + i * 4);
    }
    await app.heart(188);
    await expect(app.$('bpm')).toHaveText('188');
    await expect(app.$('hrTrend')).toBeVisible();
    const [heart, rpmBox, g] = await Promise.all([app.$('heartBox').boundingBox(), page.getByTestId('rpm-box').boundingBox(), page.getByTestId('gauge').boundingBox()]);
    expect(heart!.y + heart!.height).toBeLessThanOrEqual(rpmBox!.y + 0.5);
    expect(g!.x + g!.width).toBeLessThanOrEqual(heart!.x + 1);
    expect(await app.$('heartBox').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(await inside('#bpm', '#bikepanel')).toBe(true);
    // velocímetro não invade o giro
    const [gauge, rpm] = await Promise.all([page.getByTestId('gauge').boundingBox(), page.getByTestId('rpm-box').boundingBox()]);
    expect(gauge!.x + gauge!.width).toBeLessThanOrEqual(rpm!.x + 1);

    // o modal de FTP cabe no cartão, com − e + dos lados do número
    await app.$('navFtp').click();
    expect(await inside('#ftpModal', '[data-testid="phone"]')).toBe(true);
    expect(await inside('#ftpInput', '#ftpModal')).toBe(true);
    expect(await noHorizontalScroll()).toBe(true);
  });
}

for (const [width, height] of [[320, 568], [390, 664]]) {
  test(`botões principais à vista sem rolar em ${width}x${height}`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await app.open();
    await expect(app.$('startBtn')).toBeInViewport({ ratio: 1 });
    await app.$('startBtn').click(); // sem bike: o aviso também aparece
    await expect(app.$('startBlock')).toBeInViewport({ ratio: 1 });
    await app.$('heartRow').click();
    await expect(app.$('heartPair')).toBeInViewport({ ratio: 1 });
    await app.$('heartClose').click();
    await app.$('profileRow').click();
    await expect(app.$('profileSave')).toBeInViewport({ ratio: 1 });
    await app.$('profileCancel').click();
    await app.startWithSim();
    await app.$('navBikes').click();
    await expect(app.$('backLive')).toBeInViewport({ ratio: 1 });
    await app.$('navEdit').click();
    await expect(app.$('planSave')).toBeInViewport({ ratio: 1 });
    const [a, b] = await Promise.all([app.$('planModal').boundingBox(), page.getByTestId('phone').boundingBox()]);
    expect(a!.y).toBeGreaterThanOrEqual(b!.y);
    expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y + b!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test.describe('menos movimento', () => {
  test('quem pediu menos movimento no sistema não vê animação', async ({ app, page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await app.open();
    await app.startWithSim();
    await expect(app.$('rpm')).not.toHaveText('–');
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation).length)).toBe(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation).length)).toBeGreaterThan(0);
  });
});
