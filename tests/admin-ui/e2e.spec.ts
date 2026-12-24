import { test, expect, type Page, type Locator } from '@playwright/test';
import { bruttiCategories } from '../../src/data/categories';

const endpoint = 'https://catalog-browser-test.supabase.co';
const themeKey = 'brutti-catalog-admin-theme';
const fixtureUser = {
  id: '90000000-0000-4000-8000-000000000101',
  email: 'admin-ui-fixture@example.invalid',
  role: 'authenticated', aud: 'authenticated',
  user_metadata: { full_name: 'Alex Fixture' },
  last_sign_in_at: '2026-10-13T00:00:00.000Z',
};
const token = `e30.${Buffer.from(JSON.stringify({ sub: fixtureUser.id, exp: 4102444800, role: 'authenticated' })).toString('base64url')}.test`;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const fixtureProduct = {
  id: '90000000-0000-4000-8000-000000000102', name: 'Admin UI fixture shelf', sku: 'TEST-ADMIN-UI-1',
  category_id: bruttiCategories[0].id, description: 'Isolated browser fixture product.', materials: 'Test fixture timber.',
  width: 50, depth: 50, height: 50, price: 320, status: 'published', availability: 'available', featured: false,
  created_at: '2026-10-13T00:00:00.000Z', updated_at: '2026-10-13T00:00:00.000Z',
  images: [{ id: 'admin-ui-fixture-photo', alt: 'Test fixture shelf', url: `${endpoint}/storage/v1/object/public/product-images/tests/admin-ui.png` }],
};
type FixtureOptions = {
  savedTheme?: string;
  blockThemeStorage?: boolean;
  logoutFailure?: boolean;
  role?: 'super_admin' | 'admin' | 'editor';
  displayName?: string;
  malformedStaff?: boolean;
  latestProductAudit?: "added" | "edited" | "unmatched";
};

async function backend(page: Page, options: FixtureOptions = {}) {
  let user = { ...fixtureUser, user_metadata: { full_name: options.displayName ?? fixtureUser.user_metadata.full_name } };
  let signedOut = false;
  const profileUpdates: unknown[] = [];
  await page.addInitScript(({ token, user, themeKey, savedTheme, blockThemeStorage }) => {
    localStorage.setItem('sb-catalog-browser-test-auth-token', JSON.stringify({
      access_token: token, refresh_token: 'test-refresh', token_type: 'bearer',
      expires_at: 4102444800, expires_in: 3600, user,
    }));
    if (!sessionStorage.getItem('admin-ui-fixture-initialized')) {
      if (savedTheme !== undefined) localStorage.setItem(themeKey, savedTheme);
      sessionStorage.setItem('admin-ui-fixture-initialized', 'true');
    }
    if (blockThemeStorage) {
      const read = Storage.prototype.getItem;
      const write = Storage.prototype.setItem;
      Storage.prototype.getItem = function (key: string) {
        if (key === themeKey) throw new DOMException('Theme storage blocked by fixture.', 'SecurityError');
        return read.call(this, key);
      };
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === themeKey) throw new DOMException('Theme storage blocked by fixture.', 'SecurityError');
        return write.call(this, key, value);
      };
    }
  }, { token, user, themeKey, savedTheme: options.savedTheme, blockThemeStorage: options.blockThemeStorage });
  // Fail closed if a browser configuration ever points at a real Supabase project.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname.endsWith('.supabase.co') && url.origin !== endpoint ? route.abort() : route.continue();
  });
  await page.routeWebSocket('**/realtime/v1/websocket**', () => {});
  await page.route(`${endpoint}/**`, async route => {
    const request = route.request(), url = new URL(request.url());
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/auth/v1/user') {
      if (request.method() === 'PUT') {
        const update = request.postDataJSON();
        profileUpdates.push(update);
        user = { ...user, user_metadata: { ...user.user_metadata, ...update.data } };
      }
      return json(user);
    }
    if (url.pathname === '/auth/v1/logout') {
      if (options.logoutFailure) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Fixture sign out temporarily unavailable.' }) });
      signedOut = true;
      return json({});
    }
    if (url.pathname.endsWith('/catalog_admins')) return json(signedOut ? null : { user_id: fixtureUser.id });
    if (url.pathname.endsWith('/categories')) return json(bruttiCategories);
    if (url.pathname.endsWith('/products')) return json([fixtureProduct]);
    if (url.pathname.endsWith('/rpc/catalog_capabilities')) return json({ ordering: false, imageCleanup: false, priceBasis: false });
    if (url.pathname.endsWith('/rpc/catalog_my_role')) {
      if (options.role) return json(options.role);
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Test fixture has no role-management RPC.' }) });
    }
    if (url.pathname.endsWith('/rpc/catalog_list_staff_status')) return json(options.malformedStaff ? { unexpected: true } : []);
    if (url.pathname.endsWith('/rpc/catalog_list_pending_staff')) return json([]);
    if (url.pathname.endsWith('/rpc/catalog_customer_favourites_summary')) return json({ visitors: 0, total: 0, products: [] });
    if (url.pathname.endsWith('/rpc/catalog_customer_insights')) return json({ totalViews: 0, sessions: 0, productClicks: 0, productsViewed: 0, daily: [], categories: [], products: [] });
    if (url.pathname.endsWith('/catalog_media_assets')) return json([]);
    if (url.pathname.endsWith('/catalog_activity')) {
      if (!options.latestProductAudit) return json([]);
      return json([{
        id: '90000000-0000-4000-8000-000000000120',
        actor_id: fixtureUser.id, actor_email: fixtureUser.email,
        action: options.latestProductAudit === 'added' ? 'products_created' : 'products_updated',
        resource_type: 'products', resource_name: fixtureProduct.name,
        resource_id: options.latestProductAudit === 'unmatched'
          ? '90000000-0000-4000-8000-000000000130' : fixtureProduct.id,
        created_at: new Date().toISOString(),
      }]);
    }
    if (url.pathname.includes('/storage/v1/object/public/')) return route.fulfill({ status: 200, contentType: 'image/png', body: pixel });
    return json({});
  });
  return { user: () => user, profileUpdates: () => profileUpdates, signedOut: () => signedOut };
}

async function openAdmin(page: Page) {
  await page.goto('/#/admin');
  await expect(page.locator('.profile-copy strong')).toHaveText(/.+/);
  // Recent-product teaser was removed from the approved Overview. Verify live
  // inventory data through the current glass KPI instead.
  await expect(page.getByRole('heading', { name: 'Catalog overview', exact: true })).toBeVisible();
  // Desktop and phone have different approved dashboard summaries. Read the
  // accessible value, rather than concatenating its animated and SR-only spans.
  const total = page.locator('.catalog-command-meta:visible > :first-child strong > span:not([aria-hidden])');
  await expect(total).toHaveText('1');
  await page.evaluate(() => document.fonts.ready);
}

async function expectTheme(page: Page, theme: 'light' | 'dark') {
  await expect(page.locator('.admin-app')).toHaveAttribute('data-theme', theme);
  await expect(page.getByRole('button', { name: `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`, exact: true }))
    .toHaveAttribute('aria-pressed', String(theme === 'dark'));
}

// Compose translucent CSS backgrounds with ancestor surfaces before applying WCAG 2.2 contrast.
async function colors(locator: Locator, pseudo?: '::placeholder', property: 'color' | 'outlineColor' = 'color') {
  return locator.evaluate((element, { pseudo, property }) => {
    type Color = [number, number, number, number];
    const parse = (css: string): Color => {
      const values = css.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
      return [values[0], values[1], values[2], values[3] ?? 1];
    };
    const blend = (front: Color, back: Color): Color => [
      front[0] * front[3] + back[0] * (1 - front[3]),
      front[1] * front[3] + back[1] * (1 - front[3]),
      front[2] * front[3] + back[2] * (1 - front[3]), 1,
    ];
    const ancestors: Element[] = [];
    for (let parent: Element | null = element; parent; parent = parent.parentElement) ancestors.unshift(parent);
    const background = ancestors.reduce<Color>((back, ancestor) => blend(parse(getComputedStyle(ancestor).backgroundColor), back), [255, 255, 255, 1]);
    const foregroundStyle = getComputedStyle(element, pseudo);
    const textColor = parse(foregroundStyle[property]);
    // Placeholder opacity applies to its glyphs in addition to any rgba alpha.
    if (pseudo) textColor[3] *= Number(foregroundStyle.opacity);
    const foreground = blend(textColor, background);
    const luminance = (color: Color) => color.slice(0, 3).map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const foregroundLuminance = luminance(foreground), backgroundLuminance = luminance(background);
    return { foreground, background, backgroundLuminance,
      contrast: (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05) };
  }, { pseudo, property });
}

async function expectReadable(page: Page, selectors: string[], darkSurface = false) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    await expect(locator, selector).toBeVisible();
    const actual = await colors(locator);
    expect(actual.contrast, `${selector}: ${JSON.stringify(actual)}`).toBeGreaterThanOrEqual(4.5);
    if (darkSurface) expect(actual.backgroundLuminance, `${selector} must use a dark surface`).toBeLessThan(0.2);
  }
}

test('Brutti collection studio preserves real product actions with new branded design', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await expect(page.locator('.admin-app.brutti-staff-redesign')).toBeVisible();
  await expect(page.locator('.sidebar .catalog-sidebar-brand img')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Catalog overview' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Product View Analytics' })).toBeVisible();
  await expect(page.locator('.catalog-command-art > img')).toBeVisible();
  await page.getByRole('button', { name: 'Open gallery' }).click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.catalog-gallery-card')).toContainText(fixtureProduct.name);
});

test('premium sidebar has clear workspace hierarchy and a pinned public-catalog action', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const sidebar = page.locator('.admin-app .sidebar');
  const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
  await expect(sidebar.locator('.sidebar-brand-mark')).toHaveCount(0);
  await expect(sidebar.locator('.catalog-sidebar-brand img')).toBeVisible();
  // The already-published forest editorial sidebar intentionally hides
  // duplicated workspace/group labels and displays the official logo instead.
  await expect(sidebar.locator('.workspace-label')).toBeHidden();
  await expect(navigation.locator('.nav-group-label').first()).toBeHidden();
  await expect(sidebar.locator('.catalog-sidebar-brand img')).toBeVisible();
  await expect(sidebar.locator('.sidebar-last-change')).toHaveCount(0);
  await expect(sidebar.locator('.sidebar-utility .sidebar-public-link')).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page');
  await navigation.getByRole('button', { name: /Products/ }).click();
  await expect(navigation.getByRole('button', { name: /Products/ })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('button', { name: 'Overview', exact: true })).not.toHaveAttribute('aria-current', 'page');

  const styles = await sidebar.evaluate(el => {
    const computed = getComputedStyle(el);
    return { background: computed.backgroundColor, width: el.getBoundingClientRect().width };
  });
  expect(styles.width).toBeGreaterThanOrEqual(278);
  expect(styles.width).toBeLessThanOrEqual(282);
  expect(styles.background).toBe('rgb(234, 244, 237)');
  const rail = await sidebar.evaluate(el => ({
    activeIconFill: getComputedStyle(el.querySelector('.nav-item.active .nav-icon')!).backgroundColor,
    footerFill: getComputedStyle(el.querySelector('.sidebar-public-link')!).backgroundColor,
    activeRadius: getComputedStyle(el.querySelector('.nav-item.active')!).borderRadius,
  }));
  expect(parseFloat(rail.activeRadius)).toBeGreaterThan(0);
  expect(rail.activeIconFill).toBeTruthy();
  expect(rail.footerFill).toBeTruthy();
  const menu = await sidebar.locator('nav .nav-item').first().evaluate(el => ({
    font: parseFloat(getComputedStyle(el).fontSize),
    height: el.getBoundingClientRect().height,
    icon: el.querySelector('.nav-icon')?.getBoundingClientRect().width ?? 0,
  }));
  expect(menu.font).toBeGreaterThanOrEqual(13);
  expect(menu.height).toBeGreaterThanOrEqual(40);
  expect(menu.icon).toBeGreaterThanOrEqual(17);
  await expectReadable(page, [
    '.sidebar nav .nav-item.active',
    '.sidebar .sidebar-public-copy strong',
    '.sidebar .sidebar-public-copy small',
  ]);
});

test('mobile bottom navigation remains useful on narrow and short screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  const nav = page.getByRole('navigation', { name: 'Mobile admin navigation' });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'More navigation options' }).click();
  const more = page.getByRole('region', { name: 'More navigation options' });
  await expect(more).toBeVisible();
  expect(await more.evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth)).toBe(true);
  await more.getByRole('button', { name: 'Public catalog' }).click();
  await expect(page.getByRole('heading', { name: "Brutti's Collection", exact: true })).toBeVisible();
});

test('latest change appears only on Overview, not in sidebar, and opens Activity Log', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const snapshot = page.getByRole('region', { name: 'Latest catalog updates' });
  await expect(snapshot).toBeVisible();
  await expect(snapshot.getByRole('heading', { name: 'Latest updates' })).toBeVisible();
  await expect(page.locator('.sidebar .catalog-last-activity')).toHaveCount(0);
  await expect(page.locator('.sidebar .sidebar-last-change')).toHaveCount(0);
  await snapshot.getByRole('button', { name: 'View activity' }).click();
  await expect(page.getByRole('heading', { name: 'Activity history.' })).toBeVisible();
  await expect(snapshot).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test('Latest change has readable, curved glass in ' + theme + ' mode', async ({ page }) => {
    await backend(page, { savedTheme: theme });
    await openAdmin(page);
    const card = page.getByRole('region', { name: 'Latest catalog updates' });
    await expect(card).toBeVisible();
    const appearance = await card.evaluate(element => {
      const style = getComputedStyle(element);
      return {
        display: style.display,
        radius: parseFloat(style.borderTopLeftRadius),
        blur: style.backdropFilter,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        border: style.borderTopWidth,
      };
    });
    expect(appearance.display).not.toBe('none');
    expect(appearance.radius).toBeGreaterThanOrEqual(12);
    expect(appearance.background !== 'rgba(0, 0, 0, 0)' || appearance.backgroundImage.includes('gradient(')).toBe(true);
    expect(appearance.border).toBe('1px');
    await expect(card.getByRole('heading', { name: 'Latest updates' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'View activity' })).toBeVisible();
  });
}

test('Latest change glass card is compact and usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const card = page.getByRole('region', { name: 'Latest catalog updates' });
  const action = card.getByRole('button', { name: 'View activity' });
  await expect(card).toBeVisible();
  await expect(action).toBeVisible();
  const geometry = await card.evaluate(element => {
    const button = element.querySelector('.catalog-today-feed-history')!;
    const heading = element.querySelector('.catalog-today-feed-title')!;
    return {
      radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
      buttonY: button.getBoundingClientRect().top,
      headingBottom: heading.getBoundingClientRect().bottom,
      cardRight: element.getBoundingClientRect().right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(geometry.radius).toBeGreaterThanOrEqual(12);
  expect(geometry.buttonY).toBeGreaterThanOrEqual(0);
  expect(geometry.cardRight).toBeLessThanOrEqual(geometry.viewportWidth + 1);
});

for (const lastAction of ['added', 'edited'] as const) {
  test('Latest change thumbnail matches the product last ' + lastAction, async ({ page }) => {
    await backend(page, { savedTheme: 'light', latestProductAudit: lastAction });
    await openAdmin(page);
    const activity = page.getByRole('region', { name: 'Latest catalog updates' });
    await expect(activity).toBeVisible();
    await expect(activity).toContainText(fixtureProduct.name);
    await expect(activity).toContainText(lastAction === 'added' ? 'Added' : 'Edited');
    const photo = activity.locator('.catalog-today-feed-photo img');
    await expect(photo).toBeVisible();
    await expect(activity.getByRole('link', { name: 'Open full-size photo of ' + fixtureProduct.name + ' (new tab)' })).toHaveAttribute('href', fixtureProduct.images[0].url);
    await expect(photo).toHaveAttribute('src', fixtureProduct.images[0].url);
    const photoBox = await activity.locator('.catalog-today-feed-photo').boundingBox();
    const detailsBox = await activity.locator('.catalog-today-feed-copy').boundingBox();
    expect(photoBox && detailsBox && photoBox.x < detailsBox.x).toBeTruthy();
    await activity.getByRole('button', { name: 'View activity' }).click();
    await expect(page.getByRole('heading', { name: 'Activity history.' })).toBeVisible();
  });
}

test('Activity Snapshot never substitutes an unrelated product photo', async ({ page }) => {
  await backend(page, { savedTheme: 'light', latestProductAudit: 'unmatched' });
  await openAdmin(page);
  const snapshot = page.getByRole('region', { name: 'Latest catalog updates' });
  await expect(snapshot).toContainText(fixtureProduct.name);
  await expect(snapshot.locator('.catalog-today-feed-photo img')).toHaveCount(0);
  await expect(snapshot.getByLabel('No product photo available')).toBeVisible();
});

test('mobile summary cards display real counts and open filtered draft inventory', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const totals = page.locator('.catalog-command-meta-mobile');
  const draft = totals.getByRole('button', { name: 'View draft products' });
  await expect(draft.locator('strong > span:not([aria-hidden])')).toHaveText('0');
  await expect(totals.getByRole('button', { name: 'View published products' }).locator('strong > span:not([aria-hidden])')).toHaveText('1');
  await draft.click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Quick product filters' }).getByRole('button', { name: /Draft/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
});

test('Overview reports catalog sync and navigates to the live product inventory', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await expect(page.locator('.sidebar-public-sync')).toHaveText(/Catalog synced/);
  await page.getByRole('button', { name: 'View products', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.product-cell')).toContainText(fixtureProduct.name);
  await page.getByRole('group', { name: 'Quick product filters' }).getByRole('button', { name: /Draft/ }).click();
  await expect(page.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
});

test('Overview animations respect reduced motion and keep real metrics', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  const animations = await page.evaluate(() => ({
    hero: getComputedStyle(document.querySelector('.catalog-command')!).animationName,
    category: getComputedStyle(document.querySelector('.atelier-category-track > span')!).animationName,
    analytics: getComputedStyle(document.querySelector('.customer-insights-panel')!).animationName,
  }));
  expect(animations).toEqual({ hero: 'none', category: 'none', analytics: 'none' });
  await expect(page.locator('.catalog-command-meta-desktop > span').first().locator('strong > span:not([aria-hidden])')).toHaveText('1');
  await expect(page.locator('.atelier-category-row')).toHaveCount(Math.min(5, bruttiCategories.length));
});

test('overview shows live catalog totals and opens filtered inventory', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  await expect(page.getByRole('heading', { name: 'Product View Analytics' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Categories', exact: true })).toBeVisible();
  await expect(page.locator('.catalog-command')).toBeVisible();
  await expect(page.locator('.atelier-category-row')).toHaveCount(Math.min(5, bruttiCategories.length));
  const category = page.locator('.atelier-categories').getByRole('button', { name: /View .*1 products/ });
  await expect(category.locator('img')).toBeVisible();
  await category.click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.product-cell')).toContainText(fixtureProduct.name);
});

test('desktop overview shows actual counts, category photos and the analytics date filter', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const metrics = page.locator('.catalog-command-meta-desktop > span');
  await expect(metrics).toHaveCount(3);
  await expect(metrics.locator('strong > span:not([aria-hidden])')).toHaveText(['1', String(bruttiCategories.length), '0']);
  await expect(page.locator('.brutti-category-row img').first()).toBeVisible();
  for (const days of [7, 90]) {
    await page.getByRole('button', { name: /Analytics date range/ }).click();
    await page.getByRole('button', { name: 'Last ' + days + ' days', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Analytics date range: Last ' + days + ' days' })).toBeVisible();
  }
  await expectReadable(page, ['.catalog-command-meta-desktop > span', '.brutti-glass-panel-title h2', '.brutti-category-name strong']);
});

for (const theme of ['light','dark'] as const) {
  test('glass analytics preserves readable text and rounded cards (' + theme + ')', async ({ page }) => {
    await backend(page, { savedTheme: theme });
    await openAdmin(page);
    const surfaces = page.locator('.brutti-glass-panels > section');
    await expect(surfaces).toHaveCount(2);
    const appearance = await surfaces.evaluateAll(items => items.map(element => ({
      radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
      blur: getComputedStyle(element).backdropFilter,
    })));
    expect(appearance.every(item => item.radius >= 10)).toBe(true);
    await expect(page.getByRole('heading', { name: 'Product View Analytics' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Categories', exact: true })).toBeVisible();
    await expectReadable(page, [
      '.customer-insights-heading h2',
      '.brutti-glass-panel-title h2',
      '.brutti-category-name strong',
    ]);
  });
}

test('mobile glass dashboard keeps its width and real stats in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await expectTheme(page, 'dark');
  await expect(page.locator('.overview-stats .overview-stat')).toHaveCount(5);
  await expect(page.locator('.brutti-glass-panels > section')).toHaveCount(2);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('workshop category directory navigates to product filters without changing data', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  const directory = page.locator('.atelier-categories');
  await expect(directory).toBeVisible();
  await directory.getByRole('button', { name: /View .* products/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.product-cell').first()).toBeVisible();
});

test('collection inventory uses premium table hierarchy and live search filters', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await expect(page.locator('.overview-collection')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /Products/ }).click();
  const panel = page.locator('.catalog-products-panel.catalog-collection-v3');
  await expect(panel).toBeVisible();
  await expect(page.locator('.catalog-product-hero-eyebrow')).toContainText('Inventory');
  await expect(page.locator('.catalog-product-hero-meta')).toContainText('1 products');
  await expect(panel.locator('.catalog-inventory-table tbody tr')).toHaveCount(1);
  const metrics = await panel.evaluate(el => {
    const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
    return {
      titleSize: parseFloat(getComputedStyle(document.querySelector('.catalog-product-hero h1')!).fontSize),
      searchHeight: rect('.table-toolbar .search-input').height,
      imageWidth: rect('.table-scroll .product-cell img').width,
      editWidth: rect('.row-actions .icon-button').width,
      tableScrollable: el.querySelector('.table-scroll')!.scrollWidth >= el.querySelector('.table-scroll')!.clientWidth,
    };
  });
  expect(metrics.titleSize).toBeGreaterThanOrEqual(18);
  expect(metrics.searchHeight).toBeGreaterThanOrEqual(39);
  expect(metrics.imageWidth).toBeGreaterThanOrEqual(45);
  expect(metrics.editWidth).toBeGreaterThanOrEqual(30);
  expect(metrics.tableScrollable).toBe(true);

  await panel.getByLabel('Search products').fill('not-a-real-product-name');
  await expect(panel.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
  await panel.locator('.catalog-products-filter-summary button').click();
  await expect(panel.locator('.catalog-inventory-table tbody tr')).toHaveCount(1);
  await panel.getByRole('button', { name: `Edit ${fixtureProduct.name}`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit product', exact: true })).toBeVisible();
});

test('collection inventory remains readable in dark mode and on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Mobile admin navigation' }).getByRole('button', { name: 'Products' }).click();
  const panel = page.locator('.catalog-products-panel.catalog-collection-v3');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.table-toolbar .search-input')).toBeVisible();
  await expect(panel.locator('.catalog-gallery-card')).toContainText(fixtureProduct.name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expectReadable(page, [
    '.catalog-product-hero h1',
    '.catalog-gallery-body strong',
    '.catalog-gallery-id-value',
  ], true);
});

test('catalog products toggle between persistent Table and Gallery views', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /Products/ }).click();
  const gallery = page.getByRole('button', { name: 'Gallery view' });
  await expect(gallery).toBeVisible();
  await gallery.click();
  await expect(gallery).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.catalog-gallery-card')).toHaveCount(1);
  await expect(page.locator('.catalog-gallery-card').first()).toContainText('Admin UI fixture shelf');
  await page.getByRole('button', { name: 'Table view' }).click();
  await expect(page.locator('.product-cell').first()).toContainText('Admin UI fixture shelf');
  await expect(page.locator('.catalog-gallery-card')).toHaveCount(0);
});

test('quick status filters and category card navigation find matching products', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  const nav = page.getByRole('navigation', { name: 'Admin navigation' });
  await nav.getByRole('button', { name: /Products/ }).click();
  const controls = page.getByRole('group', { name: 'Quick product filters' });
  await controls.getByRole('button', { name: /Draft/ }).click();
  await expect(page.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
  await controls.getByRole('button', { name: /Published/ }).click();
  await expect(page.locator('.product-cell').first()).toContainText('Admin UI fixture shelf');
  await nav.getByRole('button', { name: /^Categories/ }).click();
  await page.locator('.category-card').first().locator('.category-cover').click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.product-cell').first()).toContainText('Admin UI fixture shelf');
});

test('category actions have premium hierarchy without sacrificing Edit and disabled Delete', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' })
    .getByRole('button', { name: /^Categories/ }).click();
  const card = page.locator('.category-card').first();
  const view = card.locator('.category-cover');
  const edit = card.getByRole('button', { name: /^Edit .* category$/ });
  const remove = card.getByRole('button', { name: /^Delete .* category$/ });
  await expect(view).toBeVisible();
  await expect(edit).toBeVisible();
  await expect(remove).toBeEnabled();
  await remove.click();
  const deletion = page.getByRole('dialog', { name: /^Delete / });
  await expect(deletion).toContainText('1 product will also be deleted');
  await expect(deletion.getByRole('button', { name: /Delete category/i })).toBeDisabled();
  await deletion.getByRole('button', { name: 'Cancel' }).click();
  const styles = await card.evaluate(el => {
    const controls = [...el.querySelectorAll<HTMLButtonElement>('.category-card-corner-actions button')];
    return controls.map(button => {
      const css = getComputedStyle(button);
      return { height: button.getBoundingClientRect().height, background: css.backgroundColor, radius: css.borderRadius };
    });
  });
  expect(styles).toHaveLength(2);
  for (const s of styles) {
    expect(s.height).toBeGreaterThanOrEqual(28);
    expect(parseFloat(s.radius)).toBeGreaterThanOrEqual(9);
    expect(s.background).not.toBe('rgba(0, 0, 0, 0)');
  }
  expect(styles[0].background).not.toBe(styles[1].background);
  await edit.click();
  await expect(page.getByRole('dialog', { name: 'Edit category' })).toBeVisible();
});

test('premium category actions fit a phone in dark mode and remain accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Mobile admin navigation' }).getByRole('button', { name: 'Categories' }).click();
  const card = page.locator('.category-card').first();
  await expect(card.locator('.category-cover')).toBeVisible();
  await expect(card.getByRole('button', { name: /^Edit .* category$/ })).toBeVisible();
  await expect(card.locator('.category-corner-delete')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expectReadable(page, [
    '.category-card .category-title-link',
    '.category-card .category-count',
  ], true);
});

test('category cards open products from image or description while Edit stays separate', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  const nav = page.getByRole('navigation', { name: 'Admin navigation' });
  await nav.getByRole('button', { name: /^Categories/ }).click();

  // Simulate a real pointer click in the card image, which is intentionally
  // covered by the stretched View products target (not a click on the image DOM node).
  const clickCardArea = async (selector: string) => {
    const bounds = await page.locator('.category-card').first().locator(selector).boundingBox();
    expect(bounds).not.toBeNull();
    await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  };
  await clickCardArea('.category-cover');
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filter by category: ' + bruttiCategories[0].name })).toBeVisible();
  await expect(page.locator('.product-cell').first()).toContainText(fixtureProduct.name);

  await nav.getByRole('button', { name: /^Categories/ }).click();
  await clickCardArea('.category-card-body > p');
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filter by category: ' + bruttiCategories[0].name })).toBeVisible();

  await nav.getByRole('button', { name: /^Categories/ }).click();
  await page.locator('.category-card').first().getByRole('button', { name: /^Edit .* category$/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit category' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog' }).click();

  const keyboardButton = page.locator('.category-card').first().locator('.category-cover');
  await keyboardButton.focus();
  await expect(keyboardButton).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Filter by category: ' + bruttiCategories[0].name })).toBeVisible();
});

test('premium Products Workbench shows live metadata and clean status controls', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' })
    .getByRole('button', { name: /Products/ }).click();
  const hero = page.locator('.catalog-product-hero');
  await expect(hero).toBeVisible();
  await expect(hero.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(hero).toContainText('Inventory');
  await expect(hero).toContainText('Draft products');
  await expect(hero.getByRole('button', { name: 'Add product', exact: true })).toBeVisible();
  const panel = page.locator('.catalog-products-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Quick product filters' })).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Filter by category:/ })).toBeVisible();
  await expect(panel.locator('select#status-filter')).toHaveCount(0);
  await expect(panel.locator('.catalog-inventory-table tbody tr')).toHaveCount(1);
  await panel.getByRole('group', { name: 'Quick product filters' })
    .getByRole('button', { name: /Draft/ }).click();
  await expect(panel.getByRole('heading', { name: 'No pieces found' })).toBeVisible();
  await panel.locator('.catalog-products-filter-summary').getByRole('button', { name: 'Clear filters' }).click();
  await expect(panel.locator('.catalog-inventory-table tbody tr')).toHaveCount(1);
});

test('Products exposes Bulk import photos above the filters and opens the ZIP picker', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  const nav = page.getByRole('navigation', { name: 'Admin navigation' });
  await nav.getByRole('button', { name: /Products/ }).click();
  const panel = page.locator('.table-panel');
  const upload = page.locator('.catalog-product-hero').getByRole('button', { name: 'Bulk import photos', exact: true });
  await expect(upload).toBeVisible();
  await expect(upload).toBeEnabled();
  await expect(panel.getByLabel('Search products')).toBeVisible();
  await upload.click();
  const dialog = page.getByRole('dialog', { name: 'Attach original catalogue photos' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type="file"]')).toHaveAttribute('accept', /zip/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('header provides my profile and a dark-mode toggle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await backend(page);
  await page.goto('/#/admin');
  const header = page.locator('.topbar');
  await expect(header.getByRole('button', { name: 'Open account menu', exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Switch to dark mode', exact: true })).toBeVisible();
  await header.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await expect(header.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeVisible();
  await expect(header.getByRole('menuitem', { name: 'My profile', exact: true })).toBeVisible();
  await expect(header.getByRole('menu', { name: 'Account' })).toContainText(fixtureUser.email);
  await expect(header.locator('.profile-copy strong')).toHaveText('Alex Fixture');
  // Roles are displayed on the existing account profile rather than the header.
  await header.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.locator('.account-role')).toHaveText('Catalog administrator');
  await expect(header.locator('.profile-avatar')).toHaveText('AF');
  await expect(page.locator('.sidebar .account')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: 'My profile', exact: true })).toHaveCount(0);
});

test('header profile opens the existing account form and saved Auth metadata updates the header', async ({ page }) => {
  const db = await backend(page, { role: 'admin' });
  await openAdmin(page);
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.locator('.account-role')).toHaveText('Admin');
  await expect(page.getByRole('heading', { name: 'My profile.', exact: true })).toBeVisible();
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue('Alex Fixture');
  await expect(page.getByLabel('Login email', { exact: true })).toHaveAttribute('readonly', '');
  await page.getByLabel('Display name', { exact: true }).fill('  Morgan   Fixture  ');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Your profile has been updated.' })).toBeVisible();
  await expect(page.locator('.profile-copy strong')).toHaveText('Morgan Fixture');
  await expect(page.locator('.profile-avatar')).toHaveText('MF');
  await expect(page.locator('.account-identity h2')).toHaveText('Morgan Fixture');
  expect(db.user().user_metadata.full_name).toBe('Morgan Fixture');
  expect(db.profileUpdates()).toEqual([expect.objectContaining({ data: { full_name: 'Morgan Fixture' } })]);
  await page.reload();
  await expect(page.locator('.profile-copy strong')).toHaveText('Morgan Fixture');
});

test('header sign out terminates the intercepted session', async ({ page }) => {
  const db = await backend(page);
  await openAdmin(page);
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Brutti’s Collection', exact: true })).toBeVisible();
  expect(db.signedOut()).toBe(true);
});

test('failed remote header sign out reports its error after leaving My profile', async ({ page }) => {
  const db = await backend(page, { logoutFailure: true, savedTheme: 'dark' });
  await openAdmin(page);
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Fixture sign out temporarily unavailable.');
  await expect(page.getByRole('heading', { name: 'Brutti’s Collection', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sb-catalog-browser-test-auth-token'))).toBeNull();
  expect(db.signedOut()).toBe(false);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`first admin visit defaults to light with ${colorScheme} system preference without saving a choice`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await backend(page);
    await openAdmin(page);
    await expectTheme(page, 'light');
    expect(await page.evaluate(key => localStorage.getItem(key), themeKey)).toBeNull();
  });

  test(`saved ${colorScheme} choice overrides the opposite system preference`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: colorScheme === 'dark' ? 'light' : 'dark' });
    await backend(page, { savedTheme: colorScheme });
    await openAdmin(page);
    await expectTheme(page, colorScheme);
    await page.reload();
    await expectTheme(page, colorScheme);
  });

  test(`invalid saved theme defaults to light with ${colorScheme} system preference`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await backend(page, { savedTheme: 'invalid-fixture-value' });
    await openAdmin(page);
    await expectTheme(page, 'light');
  });
}

test('explicit theme choices persist across reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await backend(page);
  await openAdmin(page);
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expectTheme(page, 'dark');
  expect(await page.evaluate(key => localStorage.getItem(key), themeKey)).toBe('dark');
  await page.reload();
  await expectTheme(page, 'dark');
  await page.getByRole('button', { name: 'Switch to light mode', exact: true }).click();
  await expectTheme(page, 'light');
  await page.reload();
  await expectTheme(page, 'light');
  expect(await page.evaluate(key => localStorage.getItem(key), themeKey)).toBe('light');
});

test('blocked theme storage still allows the admin UI and theme switch', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ colorScheme: 'dark' });
  await backend(page, { blockThemeStorage: true });
  await openAdmin(page);
  await expectTheme(page, 'light');
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expectTheme(page, 'dark');
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue('Alex Fixture');
  expect(errors).toEqual([]);
});

test('unavailable role-management RPC keeps Users hidden but approved admins can view Activity after theme changes', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Account Permission', exact: true })).toHaveCount(0);
  await expect(navigation.getByRole('button', { name: 'Activity log', exact: true })).toBeVisible();
  await expect(page.locator('.account-role')).toHaveText('Catalog administrator');
});

for (const role of ['super_admin', 'admin', 'editor'] as const) {
  test(`${role} navigation retains existing management permission gates`, async ({ page }) => {
    await backend(page, { role, savedTheme: 'dark' });
    await openAdmin(page);
    await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
    await expect(page.locator('.account-role')).toHaveText(role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Admin' : 'Editor');
    const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
    await expect(navigation.getByRole('button', { name: 'Account Permission', exact: true })).toHaveCount(role === 'editor' ? 0 : 1);
    if (role !== 'editor') {
      await navigation.getByRole('button', { name: 'Account Permission' }).click();
      await expect(page.getByRole('heading', { name: 'Account Permission' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add user', exact: true })).toHaveCount(role === 'super_admin' ? 1 : 0);
    }
    await expect(navigation.getByRole('button', { name: /^Categories/ })).toHaveCount(role === 'editor' ? 0 : 1);
    await expect(navigation.getByRole('button', { name: 'Activity log', exact: true })).toBeVisible();
  });
}

test('malformed staff response reports an error without crashing admin navigation', async ({ page }) => {
  await backend(page, { role: 'super_admin', malformedStaff: true });
  await openAdmin(page);
  const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
  await navigation.getByRole('button', { name: 'Account Permission' }).click();
  await expect(page.getByRole('alert')).toContainText('The staff directory returned an invalid response');
  await navigation.getByRole('button', { name: /^Products/ }).click();
  await expect(page.getByRole('button', { name: 'Edit Admin UI fixture shelf', exact: true })).toBeVisible();
});

test('dark admin navigation leaves the public catalog light and preserves the saved admin choice', async ({ page }) => {
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await expectTheme(page, 'dark');
  await page.locator('.sidebar').getByRole('button', { name: 'View public catalog', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Considered spaces/, exact: true })).toBeVisible();
  await expect(page.locator('[data-theme]')).toHaveCount(0);
  await expect(page.locator('.admin-app')).toHaveCount(0);
  const publicSurface = await colors(page.locator('.pub-app'));
  expect(publicSurface.backgroundLuminance).toBeGreaterThan(0.7);
  await expect(page.locator('.pub-catalog-tile')).toContainText(fixtureProduct.name);
  await page.goto('/#/admin');
  await expectTheme(page, 'dark');
});

test('create product uses the shared editor layout and explicit publishing actions on mobile', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /Products/ }).click();
  await page.getByRole('button', { name: 'Add product', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create product', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#product-editor-basics')).toBeVisible();
  await expect(dialog.locator('#product-editor-photos')).toBeVisible();
  await expect(dialog.locator('#product-editor-specs')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add a product photo' })).toBeVisible();
  await expect(dialog.locator('.catalog-editor-actionbar')).toBeVisible();
  await expect(dialog.locator('.editor-side')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Publish product', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'View live', exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Current product status: draft')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save product' })).toBeVisible();
  await expect(dialog.getByText('Display order', { exact: true })).toHaveCount(0);
  const inOrder = await dialog.evaluate(element => {
    const photos = element.querySelector('#product-editor-photos');
    const specs = element.querySelector('#product-editor-specs');
    return !!photos && !!specs && !!(photos.compareDocumentPosition(specs) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(inOrder).toBe(true);
  await expect(dialog.getByRole('switch', { name: /Best Seller/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 780 });
  const sectionsFit = await dialog.locator('.editor-columns').evaluate(element => {
    const basics = element.querySelector('#product-editor-basics')!.getBoundingClientRect();
    const photos = element.querySelector('#product-editor-photos')!.getBoundingClientRect();
    return basics.right <= innerWidth + 1 && photos.right <= innerWidth + 1 && photos.top >= basics.bottom;
  });
  expect(sectionsFit).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Save product' })).toBeVisible();
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', { name: 'Close product editor', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('dark theme covers table, navigation, product and category forms, and account surfaces with readable text', async ({ page }) => {
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /Products/ }).click();
  await expectReadable(page, ['.profile-copy strong', '.sidebar .nav-item.active', '.product-cell strong', '.product-cell small', 'thead th', '.price-cell', '.status-badge', '.catalog-product-hero-main p', '.table-footer'], true);
  const searchPlaceholder = await colors(page.getByRole('textbox', { name: 'Search products', exact: true }), '::placeholder');
  expect(searchPlaceholder.contrast, `Search placeholder: ${JSON.stringify(searchPlaceholder)}`).toBeGreaterThanOrEqual(4.5);
  for (const selector of ['.theme-toggle svg', '.header-profile svg']) {
    const actual = await colors(page.locator(selector));
    expect(actual.contrast, `${selector}: ${JSON.stringify(actual)}`).toBeGreaterThanOrEqual(3);
  }
  await page.getByRole('button', { name: `Edit ${fixtureProduct.name}`, exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit product', exact: true });
  await expect(editor).toBeVisible();
  await expectReadable(page, ['.catalog-editor-actionbar', '.editor-form label', '.editor-form input:not([type="checkbox"]):not([type="file"])', '.editor-form textarea'], true);
  const save = await colors(editor.getByRole('button', { name: 'Save product', exact: true }));
  expect(save.contrast, `Save product: ${JSON.stringify(save)}`).toBeGreaterThanOrEqual(4.5);
  await editor.getByRole('button', { name: 'Close product editor' }).click();
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /^Categories/ }).click();
  await expectReadable(page, ['.category-card-body h2', '.category-card-body p', '.category-count'], true);
  await page.locator('.category-card').first().getByRole('button', { name: /^Edit .* category$/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit category', exact: true })).toBeVisible();
  await expectReadable(page, ['.modal-heading h2', '.category-editor-label', '.category-form input'], true);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await expectReadable(page, ['.account-identity h2', '.account-identity p', '.account-role', '.account-settings label', '#account-name', '#account-email', '.account-hint', '.account-mini p', '.account-privacy'], true);
});

test('keyboard users can switch theme and open their profile', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const toggle = page.getByRole('button', { name: 'Switch to dark mode', exact: true });
  await page.keyboard.press('Tab');
  await toggle.focus();
  await expect(toggle).toBeFocused();
  const focusAppearance = await toggle.evaluate(element => ({
    visible: element.matches(':focus-visible'),
    width: Number.parseFloat(getComputedStyle(element).outlineWidth),
    style: getComputedStyle(element).outlineStyle,
  }));
  expect(focusAppearance).toMatchObject({ visible: true, style: 'solid' });
  expect(focusAppearance.width).toBeGreaterThanOrEqual(2);
  const focusColors = await colors(toggle, undefined, 'outlineColor');
  expect(focusColors.contrast, `Light keyboard focus outline: ${JSON.stringify(focusColors)}`).toBeGreaterThanOrEqual(3);
  await page.keyboard.press('Space');
  await expectTheme(page, 'dark');
  const profile = page.getByRole('button', { name: 'Open account menu', exact: true });
  await profile.focus();
  await expect(profile).toBeFocused();
  await page.keyboard.press('Enter');
  const myProfile = page.getByRole('menuitem', { name: 'My profile', exact: true });
  await expect(myProfile).toBeVisible();
  await myProfile.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'My profile.', exact: true })).toBeVisible();
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
});

for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 1000 }, { width: 844, height: 390 }]) {
  test(`light and dark fixture layouts remain usable at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await backend(page, { savedTheme: 'light', displayName: 'A long fixture display name for narrow screens' });
    await openAdmin(page);
    const mobile = page.getByRole('navigation', { name: 'Mobile admin navigation', exact: true });
    if (await mobile.isVisible()) await mobile.getByRole('button', { name: /Products/ }).click();
    else {
      if (viewport.width <= 800) await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('navigation', { name: 'Admin navigation', exact: true }).getByRole('button', { name: /Products/ }).click();
    }
    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
      await expectTheme(page, theme);
      await page.evaluate(() => document.fonts.ready);
      const overflowAudit = await page.evaluate(() => {
        const limit = innerWidth;
        const violating = Array.from(document.querySelectorAll<HTMLElement>('body *'))
          .map(element => {
            const box = element.getBoundingClientRect();
            return { element: element.tagName.toLowerCase(), className: typeof element.className === 'string' ? element.className.slice(0, 110) : '', left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width) };
          })
          .filter(box => box.right > limit + 2 && box.width > 0 && box.left < limit)
          .slice(0, 15);
        return { document: document.documentElement.scrollWidth, viewport: limit, violating };
      });
      expect(overflowAudit.document, `${theme} document overflow: ${JSON.stringify(overflowAudit)}`).toBeLessThanOrEqual(overflowAudit.viewport);
      const collisions = await page.locator('.topbar').evaluate(header => {
        const selectors = ['.catalog-mobile-menu', '.catalog-header-search', '.header-profile', '.catalog-header-icon-button', '[aria-label="Switch to dark mode"]', '[aria-label="Switch to light mode"]'];
        const boxes = selectors.flatMap(selector => {
          const element = header.querySelector(selector);
          if (!element || getComputedStyle(element).display === 'none') return [];
          const rect = element.getBoundingClientRect();
          return rect.width && rect.height ? [{ selector, rect }] : [];
        });
        return boxes.flatMap((a, index) => boxes.slice(index + 1).filter(b =>
          a.rect.left < b.rect.right - 1 && b.rect.left < a.rect.right - 1 && a.rect.top < b.rect.bottom - 1 && b.rect.top < a.rect.bottom - 1,
        ).map(b => `${a.selector} overlaps ${b.selector}`));
      });
      expect(collisions, `${theme} header controls overlap`).toEqual([]);
      const escaped = await page.locator('.topbar').evaluate(header => {
        const frame = header.getBoundingClientRect();
        return Array.from(header.querySelectorAll('.topbar-actions button')).filter(button => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && (rect.left < frame.left - 1 || rect.right > frame.right + 1 || rect.top < frame.top - 1 || rect.bottom > frame.bottom + 1);
        }).map(button => button.getAttribute('aria-label') || button.textContent);
      });
      expect(escaped, `${theme} header controls must fit their header`).toEqual([]);
      await expect(page.getByRole('button', { name: 'Open account menu', exact: true })).toBeVisible();
      if (viewport.width > 800) {
        const sidebarBounds = await page.locator('.admin-app .sidebar').evaluate(sidebar => {
          const rail = sidebar.getBoundingClientRect();
          const nav = sidebar.querySelector('nav')!.getBoundingClientRect();
          const firstItem = sidebar.querySelector('nav .nav-item')!.getBoundingClientRect();
          const workspace = sidebar.querySelector('.catalog-sidebar-head')!.getBoundingClientRect();
          return { railLeft: rail.left, navLeft: nav.left, navRight: nav.right, itemLeft: firstItem.left, workspaceLeft: workspace.left, railRight: rail.right };
        });
        expect(sidebarBounds.railLeft).toBeGreaterThanOrEqual(0);
        expect(sidebarBounds.navLeft).toBeGreaterThanOrEqual(sidebarBounds.railLeft);
        expect(sidebarBounds.itemLeft).toBeGreaterThanOrEqual(sidebarBounds.railLeft);
        expect(sidebarBounds.workspaceLeft).toBeGreaterThanOrEqual(sidebarBounds.railLeft);
        expect(sidebarBounds.navRight).toBeLessThanOrEqual(sidebarBounds.railRight);
      }
      const screenshot = testInfo.outputPath(`admin-test-fixtures-${theme}-${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: screenshot, fullPage: true });
      await testInfo.attach(`admin fixture ${theme} ${viewport.width}x${viewport.height}`, { path: screenshot, contentType: 'image/png' });
      if (viewport.width <= 390) {
        const card = page.locator('.catalog-gallery-card').first();
        await expect(card).toContainText(fixtureProduct.name);
        const fits = await card.evaluate(element => {
          const cardBounds = element.getBoundingClientRect();
          return cardBounds.left >= 0 && cardBounds.right <= innerWidth + 1 &&
            [...element.querySelectorAll('.catalog-gallery-body strong, .catalog-gallery-id-value')].every(item => {
              const range = document.createRange(); range.selectNodeContents(item);
              const bounds = range.getBoundingClientRect();
              return bounds.left >= cardBounds.left - 1 && bounds.right <= cardBounds.right + 1;
            });
        });
        expect(fits, 'Product name and ID fit the mobile gallery card').toBe(true);
      }
    }
    await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My profile', exact: true }).click();
    await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Profile document overflow').toBe(true);
    const toggle = page.getByRole('button', { name: 'Switch to light mode', exact: true });
    await toggle.click();
    await expectTheme(page, 'light');
  });
}
