// The Santa hat on the round launcher, drawn by the browser: jsdom has no layout, masks or clipping.
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

const BROWSER_BUNDLE = fileURLToPath(new URL('../build/browser/index.js', import.meta.url));
const HOST = 'https://customer.example';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const PAGE_COLOR = [0, 160, 0];
const HOST_PAGE = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="background: rgb(${PAGE_COLOR})"><script src="${HOST}/sdk.js"></script></body></html>`;

const openLauncher = async (page, { unread, position = 'BOTTOM_RIGHT' }) => {
  const flowConfig = { holiday: true, feedbackButtonPosition: position, buttonColor: '#1a1aff' };
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === HOST) {
      return url.pathname === '/sdk.js'
        ? route.fulfill({ path: BROWSER_BUNDLE, contentType: 'text/javascript' })
        : route.fulfill({ contentType: 'text/html', body: HOST_PAGE });
    }
    if (url.pathname.startsWith('/config/')) {
      return route.fulfill({ headers: CORS, json: { flowConfig, projectActions: {} } });
    }
    if (url.pathname === '/sessions') {
      return route.fulfill({ headers: CORS, json: { gleapId: 'smoke-id', gleapHash: 'smoke-hash' } });
    }
    return route.abort();
  });
  const connected = new Promise((resolve) => {
    page.routeWebSocket(/gleap\.io/, resolve);
  });
  await page.goto(`${HOST}/`);
  await page.evaluate(() => window.Gleap.initialize('smoke-test-project'));
  await expect(page.locator('.gleap-holiday-hat')).toBeAttached();
  if (unread > 0) {
    (await connected).send(JSON.stringify({ name: 'update', data: { u: unread } }));
    await expect(page.locator('.bb-notification-bubble')).toHaveText(`${unread}`);
  }
  // The logo zooms in; the picture is stable once every animation has ended.
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
};

// The drawn pixels around the launcher, by position relative to its top left corner.
const readPixels = async (page) => {
  const box = await page.locator('.bb-feedback-button-icon').boundingBox();
  const clip = { x: box.x - 20, y: box.y - 30, width: 88, height: 98 };
  const png = (await page.screenshot({ clip })).toString('base64');
  const data = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, image.width, image.height).data];
  }, png);
  return (x, y) => data.slice(((y + 30) * clip.width + x + 20) * 4).slice(0, 3);
};

// The hat's red and white both have far more red than the page and the launcher.
const hatPixelsAboveLauncher = (pixelAt) => {
  let count = 0;
  for (let y = -30; y < 0; y += 1) {
    for (let x = -20; x < 68; x += 1) {
      if (pixelAt(x, y)[0] > 180) count += 1;
    }
  }
  return count;
};

for (const position of ['BOTTOM_RIGHT', 'BOTTOM_LEFT']) {
  test(`the whole hat shows next to an unread count, ${position}`, async ({ page, context }) => {
    await openLauncher(page, { unread: 0, position });
    const hatWithoutCount = hatPixelsAboveLauncher(await readPixels(page));
    expect(hatWithoutCount).toBeGreaterThan(200);

    const unreadPage = await context.newPage();
    await openLauncher(unreadPage, { unread: 4, position });
    const hatWithCount = hatPixelsAboveLauncher(await readPixels(unreadPage));

    expect(hatWithCount).toBeGreaterThan(hatWithoutCount * 0.9);
  });
}

test('the unread badge keeps its cut-out in the launcher', async ({ page }) => {
  await openLauncher(page, { unread: 4 });
  const pixelAt = await readPixels(page);

  // Just below the badge the page shows through; further in, the launcher is solid.
  const [red, green, blue] = pixelAt(45, 16);
  expect(green).toBeGreaterThan(red);
  expect(green).toBeGreaterThan(blue);
  expect(pixelAt(24, 44)).toEqual([26, 26, 255]);
});
