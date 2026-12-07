import { expect, test } from '@playwright/test';

test('the publishing build serves the current About page and article links', { tag: '@live-content' }, async ({ page, request }) => {
  const response = await request.get('search.json');
  expect(response.ok()).toBe(true);
  const posts = await response.json();

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Sakura', level: 1 })).toBeVisible();
  const entries = page.locator('.post-list-item');
  if (posts.length) {
    const first = entries.first();
    const href = await first.locator('h2 a').getAttribute('href');
    const listed = posts.find(post => post.url === href);
    expect(listed).toBeDefined();
    const pathname = new URL(listed.url, page.url()).pathname;
    await first.getByRole('link', { name: /^Read more:/ }).click();
    await expect(page).toHaveURL(url => url.pathname === pathname);
    await expect(page.getByRole('heading', { name: listed.title, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator('#post-content')).toBeAttached();
  }

  const nav = page.getByRole('navigation', { name: 'Blog navigation' });
  await nav.getByRole('link', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Archive', exact: true, level: 1 })).toBeVisible();
  const urls = await page.locator('.archive-list a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect(new Set(urls)).toEqual(new Set(posts.map(post => post.url)));

  await nav.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page).toHaveURL(/\/Blog\/about\/$/);
  const title = await page.locator('meta[property="og:title"]').getAttribute('content');
  expect(title).toBeTruthy();
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
});
