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
  latestProductAudit?: "added" | "edited" | "unmatched";
};

async function backend(page: Page, options: FixtureOptions = {}) {
  let user = { ...fixtureUser, user_metadata: { full_name: options.displayName ?? fixtureUser.user_metadata.full_name } };
  let signedOut = false;
  const profileUpdates: unknown[] = [];
  const importWrites: Record<string, unknown>[] = [];
  let productReads = 0;
  const products = [{ ...fixtureProduct }];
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
    if (url.pathname.endsWith('/catalog_media_assets')) return json([]);
    if (url.pathname.endsWith('/products')) {
      if (request.method() === 'POST') {
        expect(request.headers().prefer).not.toContain('resolution=merge-duplicates');
        const row = request.postDataJSON();
        importWrites.push(row);
        if (row.sku === 'BULK-RACE-01') {
          return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key violates products_sku_unique' } });
        }
        products.push(row);
        return json({ id: row.id });
      }
      productReads++;
      const after = url.searchParams.get('id')?.slice(3);
      const matches = products.filter(product => !after || product.id > after);
      return json(url.searchParams.get('select') === 'id,name,sku,status'
        ? matches.sort((first, second) => first.id.localeCompare(second.id)).slice(0, 1)
        : products);
    }
    if (url.pathname.endsWith('/rpc/catalog_capabilities')) return json({ ordering: false, imageCleanup: false, priceBasis: false });
    if (url.pathname.endsWith('/rpc/catalog_my_role')) {
      if (options.role) return json(options.role);
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Test fixture has no role-management RPC.' }) });
    }
    if (url.pathname.endsWith('/rpc/catalog_list_staff')) return json([]);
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
  return { products, importWrites, productReads: () => productReads, user: () => user, profileUpdates: () => profileUpdates, signedOut: () => signedOut };
}

async function openAdmin(page: Page) {
  await page.goto('/#/admin');
  await expect(page.locator('.profile-copy strong')).toHaveText(/.+/);
  // Recent-product teaser was removed from the approved Overview. Verify live
  // inventory data through the current glass KPI instead.
  await expect(page.getByRole('heading', { name: 'Catalog overview', exact: true })).toBeVisible();
  const totals = page.locator('.catalog-command-meta:visible').first();
  await expect(totals.locator('strong').first().locator('span:not([aria-hidden])')).toHaveText('1');
  await page.evaluate(() => document.fonts.ready);
}

async function openAccountAction(page: Page, name: 'My profile' | 'Sign out') {
  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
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
  await expect(page.locator('.sidebar .catalog-sidebar-logo img')).toBeVisible();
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
  await expect(sidebar.locator('.catalog-sidebar-logo img')).toBeVisible();
  await expect(sidebar.locator('.workspace-label')).toBeHidden();
  await expect(navigation.locator('.nav-group-label').first()).toHaveText('WORKSPACE');
  await expect(sidebar.locator('.catalog-sidebar-logo img')).toBeVisible();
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
  expect(parseFloat(rail.activeRadius)).toBeGreaterThanOrEqual(8);
  expect(rail.activeIconFill).toMatch(/^rgba?\(/);
  expect(rail.footerFill).toMatch(/^rgba?\(/);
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

test('mobile navigation and its More panel fit short screens and open the public catalog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  const navigation = page.getByRole('navigation', { name: 'Mobile admin navigation', exact: true });
  await expect(navigation.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await navigation.getByRole('button', { name: 'More navigation options' }).click();
  const panel = page.getByRole('region', { name: 'More navigation options' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Activity log' })).toBeVisible();
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await panel.getByRole('button', { name: 'Public catalog', exact: true }).click();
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
        background: style.background,
        border: style.borderTopWidth,
      };
    });
    expect(appearance.display).toBe('flex');
    expect(appearance.radius).toBeGreaterThanOrEqual(15);
    expect(appearance.blur).toContain('blur(');
    expect(appearance.background).toContain(theme === 'light' ? 'linear-gradient(' : 'rgb(');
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
      buttonRight: button.getBoundingClientRect().right,
      headingRight: heading.getBoundingClientRect().right,
      cardRight: element.getBoundingClientRect().right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(geometry.radius).toBeGreaterThanOrEqual(15);
  expect(geometry.buttonRight).toBeGreaterThan(geometry.headingRight);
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
    await expect(activity.getByRole('link', { name: `Open full-size photo of ${fixtureProduct.name} (new tab)` })).toHaveAttribute('href', fixtureProduct.images[0].url);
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

test('mobile overview counters show live data and open the matching product filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const totals = page.getByLabel('Current catalog totals').filter({ visible: true });
  await expect(totals.getByRole('button', { name: 'View all products' })).toContainText('1');
  await expect(totals.getByRole('button', { name: 'View published products' })).toContainText('1');
  await expect(totals.getByRole('button', { name: 'View customer favourites' })).toBeEnabled();
  const drafts = totals.getByRole('button', { name: 'View draft products' });
  await expect(drafts).toContainText('0');
  await drafts.click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Quick product filters' })
    .getByRole('button', { name: /Draft/ })).toHaveAttribute('aria-pressed', 'true');
});

test('overview silently refreshes records and exposes drafts for review', async ({ page }) => {
  const db = await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const count = db.productReads();
  db.products.push({ ...fixtureProduct, id: '90000000-0000-4000-8000-000000000195', name: 'New review fixture', sku: 'DRAFT-REVIEW', status: 'draft' });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(db.productReads).toBeGreaterThan(count);
  await page.getByRole('button', { name: 'Review drafts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Quick product filters' })
    .getByRole('button', { name: /Draft/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('New review fixture', { exact: true })).toBeVisible();
  expect(db.importWrites).toEqual([]);
});

test('Glass Overview animations respect reduced motion and keep real metrics', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  const animations = await page.evaluate(() => ({
    tile: getComputedStyle(document.querySelector('.customer-insights-kpis > button')!).animationName,
    category: getComputedStyle(document.querySelector('.atelier-category-track > span')!).animationName,
    sync: getComputedStyle(document.querySelector('.catalog-today-feed')!).animationName,
  }));
  expect(animations).toEqual({ tile: 'none', category: 'none', sync: 'none' });
  await expect(page.locator('.customer-insights-kpis > button')).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'Latest catalog updates' })).toBeVisible();
  await expect(page.locator('.atelier-category-row')).toHaveCount(Math.min(5, bruttiCategories.length));
});

test('glass overview shows real catalog health and opens filtered inventory', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  await expect(page.getByRole('heading', { name: 'Catalog overview' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Product View Analytics' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Categories(?: \d+)?$/ })).toBeVisible();
  await expect(page.locator('.catalog-command')).toBeVisible();
  await expect(page.locator('.atelier-category-row').first().locator('img')).toBeVisible();
  await expect(page.locator('.atelier-category-row')).toHaveCount(Math.min(5, bruttiCategories.length));
  await expect(page.getByRole('button', { name: /View Racks & Shelves, 1 products/ })).toBeVisible();
  await page.locator('.atelier-categories').getByRole('button', { name: /View .* products/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
});

test('analytics shows fixture metrics, category photos and a working date filter', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const metrics = page.locator('.customer-insights-kpis > button');
  await expect(metrics).toHaveCount(4);
  await expect(metrics.locator('strong > span:not([aria-hidden])')).toHaveText(['0', '0', '0', '0']);
  await expect(page.locator('.brutti-category-row img').first()).toBeVisible();
  for (const [from, to] of [[30, 7], [7, 90]]) {
    await page.getByRole('button', { name: `Analytics date range: Last ${from} days` }).click();
    await page.getByRole('group', { name: 'Date range' }).getByRole('button', { name: `Last ${to} days`, exact: true }).click();
    await expect(page.getByRole('group', { name: new RegExp(`Product views in the last ${to} days`) })).toBeVisible();
  }
  await expectReadable(page, ['.customer-insights-kpis strong', '#customer-insights-title', '.brutti-category-name strong']);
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
    expect(appearance.every(item => item.radius >= 12)).toBe(true);
    if (theme === 'light') expect(appearance.some(item => item.blur.includes('blur('))).toBe(true);
    await expect(page.getByRole('heading', { name: 'Product View Analytics' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Categories(?: \d+)?$/ })).toBeVisible();
    await expectReadable(page, [
      '.customer-insights-kpis strong',
      '#customer-insights-title',
      '.brutti-category-name strong',
      '.customer-insights-heading p',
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
  await expect(page.locator('.catalog-product-hero-eyebrow')).toHaveText('Inventory');
  await expect(page.locator('.catalog-product-hero-meta')).toContainText('1 products');
  await expect(panel.locator('.catalog-inventory-table tbody tr')).toHaveCount(1);
  const metrics = await panel.evaluate(el => {
    const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
    return {
      titleSize: parseFloat(getComputedStyle(document.getElementById('catalog-products-title')!).fontSize),
      searchHeight: rect('.table-toolbar .search-input').height,
      imageWidth: rect('.table-scroll .product-cell img').width,
      editWidth: rect('.row-actions .icon-button').width,
      tableScrollable: el.querySelector('.table-scroll')!.scrollWidth >= el.querySelector('.table-scroll')!.clientWidth,
    };
  });
  expect(metrics.titleSize).toBeGreaterThanOrEqual(18);
  expect(metrics.searchHeight).toBeGreaterThanOrEqual(42);
  expect(metrics.imageWidth).toBeGreaterThanOrEqual(54);
  expect(metrics.editWidth).toBeGreaterThanOrEqual(30);
  expect(metrics.tableScrollable).toBe(true);

  await panel.getByLabel('Search products').fill('not-a-real-product-name');
  await expect(panel.getByRole('button', { name: 'Clear filters', exact: true })).toBeVisible();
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
  await page.getByRole('navigation', { name: 'Mobile admin navigation', exact: true }).getByRole('button', { name: 'Products' }).click();
  const panel = page.locator('.catalog-products-panel.catalog-collection-v3');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.table-toolbar .search-input')).toBeVisible();
  await expect(panel.locator('.catalog-gallery-card')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expectReadable(page, [
    '.catalog-product-hero-eyebrow',
    '#catalog-products-title',
    '.catalog-gallery-card strong',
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
  await nav.getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();
  await page.locator('.category-card').first().locator('.category-title-link').click();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.locator('.product-cell').first()).toContainText('Admin UI fixture shelf');
});

test('category actions have premium hierarchy without sacrificing Edit and disabled Delete', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  await page.getByRole('navigation', { name: 'Admin navigation' })
    .getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();
  const card = page.locator('.category-card').first();
  const view = card.locator('.category-title-link');
  const edit = card.getByRole('button', { name: `Edit ${bruttiCategories[0].name} category`, exact: true });
  const remove = card.getByRole('button', { name: `Delete ${bruttiCategories[0].name} category`, exact: true });
  await expect(view).toBeVisible();
  await expect(edit).toBeVisible();
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: `Delete ${bruttiCategories[0].name}?` });
  const confirm = confirmation.getByRole('button', { name: 'Delete category + 1 products', exact: true });
  await expect(confirmation.getByRole('alert')).toContainText('1 product will also be deleted');
  await expect(confirm).toBeDisabled();
  await confirmation.getByRole('textbox').fill('Wrong name');
  await expect(confirm).toBeDisabled();
  await confirmation.getByRole('textbox').fill(bruttiCategories[0].name);
  await expect(confirm).toBeEnabled();
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  const styles = await card.evaluate(el => {
    const controls = [...el.querySelectorAll<HTMLButtonElement>('.category-card-corner-actions button')];
    return controls.map(button => {
      const css = getComputedStyle(button);
      return { height: button.getBoundingClientRect().height, background: css.backgroundColor, radius: css.borderRadius };
    });
  });
  expect(styles).toHaveLength(2);
  for (const s of styles) {
    expect(s.height).toBeGreaterThanOrEqual(32);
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
  await page.getByRole('navigation', { name: 'Mobile admin navigation', exact: true }).getByRole('button', { name: 'Categories', exact: true }).click();
  const card = page.locator('.category-card').first();
  await expect(card.locator('.category-title-link')).toBeVisible();
  await expect(card.getByRole('button', { name: `Edit ${bruttiCategories[0].name} category`, exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: `Delete ${bruttiCategories[0].name} category`, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expectReadable(page, [
    '.category-card .category-title-link',
    '.category-card .category-card-body p',
  ], true);
});

test('category cards open products from image or description while Edit stays separate', async ({ page }) => {
  await backend(page);
  await openAdmin(page);
  const nav = page.getByRole('navigation', { name: 'Admin navigation' });
  await nav.getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();

  // Simulate a real pointer click in the card image, which is intentionally
  // covered by the stretched View products target (not a click on the image DOM node).
  const clickCardArea = async (selector: string) => {
    const bounds = await page.locator('.category-card').first().locator(selector).boundingBox();
    expect(bounds).not.toBeNull();
    await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  };
  await clickCardArea('.category-cover');
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Filter by category: ${bruttiCategories[0].name}` })).toBeVisible();
  await expect(page.locator('.product-cell').first()).toContainText(fixtureProduct.name);

  await nav.getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();
  await clickCardArea('.category-card-body > p');
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Filter by category: ${bruttiCategories[0].name}` })).toBeVisible();

  await nav.getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();
  await page.locator('.category-card').first().getByRole('button', { name: `Edit ${bruttiCategories[0].name} category`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit category' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog' }).click();

  const keyboardButton = page.locator('.category-card').first().locator('.category-title-link');
  await keyboardButton.focus();
  await expect(keyboardButton).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: `Filter by category: ${bruttiCategories[0].name}` })).toBeVisible();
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
  await expect(panel.locator('tbody tr')).toHaveCount(1);
  await panel.getByRole('group', { name: 'Quick product filters' })
    .getByRole('button', { name: /Draft/ }).click();
  await expect(panel.getByRole('button', { name: 'Clear filters', exact: true })).toBeVisible();
  await panel.locator('.catalog-products-filter-summary').getByRole('button', { name: 'Clear filters' }).click();
});

test('Products exposes Bulk import files, previews duplicates and retains the original ZIP picker', async ({ page }) => {
  await backend(page);
  await page.goto('/#/admin');
  await expect(page.locator('.profile-copy strong')).toHaveText(/.+/);
  const nav = page.getByRole('navigation', { name: 'Admin navigation' });
  await nav.getByRole('button', { name: /Products/ }).click();
  const upload = page.getByRole('button', { name: 'Bulk import files', exact: true });
  await expect(upload).toBeVisible();
  await expect(upload).toBeEnabled();
  await upload.click();
  const dialog = page.getByRole('dialog', { name: 'Bulk import files' });
  await expect(dialog).toBeVisible();
  const input = dialog.locator('input[type="file"]');
  await expect(input).toHaveAttribute('accept', /json/);
  await input.setInputFiles({
    name: 'products.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([
      { name: fixtureProduct.name, sku: fixtureProduct.sku, categoryId: fixtureProduct.category_id },
      { name: 'New fixture chair', sku: 'BULK-NEW-01', categoryId: fixtureProduct.category_id },
    ])),
  });
  await dialog.getByRole('button', { name: 'Review files', exact: true }).click();
  await expect(dialog.getByText(/Duplicate detected:/)).toContainText(fixtureProduct.sku);
  await expect(dialog.getByText('1 ready · 1 duplicates · 0 invalid or failed')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import 1 drafts', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Original Brutti photo ZIP importer' }).click();
  const zip = page.getByRole('dialog', { name: 'Attach original catalogue photos' });
  await expect(zip).toBeVisible();
  await expect(zip.locator('input[type="file"]')).toHaveAttribute('accept', /zip/);
  await zip.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(zip).toHaveCount(0);
});

test('Bulk Import rechecks paginated records and inserts drafts without overwriting', async ({ page }) => {
  const db = await backend(page);
  const archived = { ...fixtureProduct, id: '90000000-0000-4000-8000-000000000180', name: 'Archived fixture', sku: 'OLD-ARCHIVED', status: 'archived' };
  db.products.push(archived);
  await page.goto('/#/admin');
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /Products/ }).click();
  await page.getByRole('button', { name: 'Bulk import files', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bulk import files' });
  const category = fixtureProduct.category_id;
  const records = [
    { name: 'Different name', sku: ' old-archived ', category },
    { name: 'New fixture draft', sku: 'BULK-NEW-01', category, status: 'published', id: fixtureProduct.id },
    { name: 'New  Fixture draft', sku: 'BULK-BATCH-01', category },
    { name: 'Late addition', sku: 'BULK-LATE-01', category },
    { name: 'Racing SKU', sku: 'BULK-RACE-01', category },
  ];
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'products.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(records)),
  });
  await dialog.getByRole('button', { name: 'Review files' }).click();
  await expect(dialog.getByText('3 ready · 2 duplicates · 0 invalid or failed')).toBeVisible();
  expect(db.importWrites).toEqual([]);
  const late = { ...fixtureProduct, id: '90000000-0000-4000-8000-000000000181', name: 'Late addition', sku: 'OTHER-SKU' };
  db.products.push(late);
  await dialog.getByRole('button', { name: 'Import 3 drafts' }).click();
  await expect(dialog.getByText('1 imported as Draft · 4 duplicates skipped · 0 save failures.')).toBeVisible();
  expect(db.importWrites.map(row => row.sku)).toEqual(['BULK-NEW-01', 'BULK-RACE-01']);
  expect(db.products.find(product => product.sku === 'BULK-NEW-01')).toMatchObject({ name: 'New fixture draft', status: 'draft', images: [] });
  expect(db.products.find(product => product.sku === 'BULK-NEW-01')?.id).not.toBe(fixtureProduct.id);
  expect(db.products.filter(product => [fixtureProduct.id, archived.id, late.id].includes(product.id))).toEqual([fixtureProduct, archived, late]);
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
  await expect(header.locator('.profile-copy strong')).toHaveText('Alex Fixture');
  await expect(header.getByRole('menu').getByText(fixtureUser.email, { exact: true })).toBeVisible();
  await expect(header.locator('.profile-avatar')).toHaveText('AF');
  await expect(page.locator('.sidebar .account')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: 'My profile', exact: true })).toHaveCount(0);
});

test('header profile opens the existing account form and saved Auth metadata updates the header', async ({ page }) => {
  const db = await backend(page, { role: 'admin' });
  await openAdmin(page);
  await openAccountAction(page, 'My profile');
  await expect(page.locator('.account-role')).toHaveText('Admin');
  await expect(page.getByRole('heading', { name: 'My profile.', exact: true })).toBeVisible();
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue('Alex Fixture');
  await expect(page.getByLabel('Login email', { exact: true })).toHaveAttribute('readonly', '');
  await page.getByLabel('Display name', { exact: true }).fill('  Morgan   Fixture  ');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(page.locator('.account-success')).toHaveText('Your profile has been updated.');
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
  await openAccountAction(page, 'Sign out');
  await expect(page.getByRole('heading', { name: 'Brutti’s Collection', exact: true })).toBeVisible();
  expect(db.signedOut()).toBe(true);
});

test('failed remote header sign out reports its error after leaving My profile', async ({ page }) => {
  const db = await backend(page, { logoutFailure: true, savedTheme: 'dark' });
  await openAdmin(page);
  await openAccountAction(page, 'My profile');
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await openAccountAction(page, 'Sign out');
  await expect(page.getByRole('alert')).toContainText('Fixture sign out temporarily unavailable.');
  await expect(page.getByRole('heading', { name: 'Brutti’s Collection', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sb-catalog-browser-test-auth-token'))).toBeNull();
  expect(db.signedOut()).toBe(false);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`first admin visit defaults to light with a ${colorScheme} system preference`, async ({ page }) => {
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

  test(`invalid saved theme falls back to light with a ${colorScheme} system preference`, async ({ page }) => {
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
  await openAccountAction(page, 'My profile');
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue('Alex Fixture');
  expect(errors).toEqual([]);
});

test('unavailable role-management RPC keeps Users hidden but approved admins can view Activity after theme changes', async ({ page }) => {
  await backend(page, { savedTheme: 'light' });
  await openAdmin(page);
  const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await openAccountAction(page, 'My profile');
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Account Permission', exact: true })).toHaveCount(0);
  await expect(navigation.getByRole('button', { name: 'Activity log', exact: true })).toBeVisible();
  await expect(page.locator('.account-role')).toHaveText('Catalog administrator');
});

for (const role of ['super_admin', 'admin', 'editor'] as const) {
  test(`${role} navigation retains existing management permission gates`, async ({ page }) => {
    await backend(page, { role, savedTheme: 'dark' });
    await openAdmin(page);
    await openAccountAction(page, 'My profile');
    await expect(page.locator('.account-role')).toHaveText(role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Admin' : 'Editor');
    const navigation = page.getByRole('navigation', { name: 'Admin navigation' });
    await expect(navigation.getByRole('button', { name: 'Account Permission', exact: true })).toHaveCount(role === 'editor' ? 0 : 1);
    await expect(navigation.getByRole('button', { name: /^Categories(?: \d+)?$/ })).toHaveCount(role === 'editor' ? 0 : 1);
    await expect(navigation.getByRole('button', { name: 'Activity log', exact: true })).toBeVisible();
  });
}

test('dark admin navigation leaves the public catalog light and preserves the saved admin choice', async ({ page }) => {
  await backend(page, { savedTheme: 'dark' });
  await openAdmin(page);
  await expectTheme(page, 'dark');
  await page.getByRole('button', { name: 'View public catalog', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Considered spaces/, exact: true })).toBeVisible();
  await expect(page.locator('[data-theme]')).toHaveCount(0);
  await expect(page.locator('.admin-app')).toHaveCount(0);
  const publicSurface = await colors(page.locator('.pub-app'));
  expect(publicSurface.backgroundLuminance).toBeGreaterThan(0.7);
  await expect(page.getByRole('article', { name: fixtureProduct.name, exact: true })).toContainText(fixtureProduct.name);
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
  const contactSheet = await dialog.locator('#product-editor-photos').boundingBox();
  const details = await dialog.locator('#product-editor-specs').boundingBox();
  expect(contactSheet && details && contactSheet.y + contactSheet.height <= details.y).toBeTruthy();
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
  await expectReadable(page, ['.catalog-editor-header-title strong', '#product-editor-basics label', '#product-editor-basics input', '#product-editor-basics textarea', '#brutti-media-section h3', '#product-editor-specs h3'], true);
  const save = await colors(editor.getByRole('button', { name: 'Save product', exact: true }));
  expect(save.contrast, `Save product: ${JSON.stringify(save)}`).toBeGreaterThanOrEqual(4.5);
  await editor.getByRole('button', { name: 'Close product editor', exact: true }).click();
  await page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name: /^Categories(?: \d+)?$/ }).click();
  await expectReadable(page, ['.category-title-link', '.category-card-body p', '.category-count'], true);
  await page.getByRole('button', { name: `Edit ${bruttiCategories[0].name} category`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit category', exact: true })).toBeVisible();
  await expectReadable(page, ['.modal-heading h2', '.category-form label', '.category-form input', '.category-cover-picker-heading strong'], true);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await openAccountAction(page, 'My profile');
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
  const action = page.getByRole('menuitem', { name: 'My profile', exact: true });
  await page.keyboard.press('Tab');
  await expect(action).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'My profile.', exact: true })).toBeVisible();
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
});

for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 1000 }, { width: 844, height: 390 }]) {
  test(`light and dark fixture layouts remain usable at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await backend(page, { savedTheme: 'light', displayName: 'A long fixture display name for narrow screens' });
    await openAdmin(page);
    if (viewport.width > 600 && viewport.width <= 800) {
      await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    }
    const navigation = page.getByRole('navigation', { name: viewport.width <= 600 ? 'Mobile admin navigation' : 'Admin navigation', exact: true });
    await navigation.getByRole('button', { name: /Products/ }).click();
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
        const selectors = ['.breadcrumbs', '.connection-pill', '.catalog-link', '.header-profile', '[aria-label="Switch to dark mode"]', '[aria-label="Switch to light mode"]', '[aria-label="Sign out"]'];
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
          const workspace = sidebar.querySelector('.nav-group-label')!.getBoundingClientRect();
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
        const galleryCard = page.getByRole('button', { name: `Edit ${fixtureProduct.name}`, exact: true });
        await expect(galleryCard).toContainText(fixtureProduct.sku);
        const text = await galleryCard.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return ['strong', '.catalog-gallery-id-value', '.catalog-gallery-category'].map(selector => {
            const label = element.querySelector(selector)!;
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            return { selector, within: text.left >= bounds.left - 1 && text.right <= bounds.right + 1, lines: range.getClientRects().length };
          });
        });
        expect(text.every(label => label.within && label.lines > 0 && label.lines <= 3), `${theme} product text stays readable within its card`).toBe(true);
      }
    }
    await openAccountAction(page, 'My profile');
    await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Profile document overflow').toBe(true);
    const toggle = page.getByRole('button', { name: 'Switch to light mode', exact: true });
    await toggle.click();
    await expectTheme(page, 'light');
  });
}
