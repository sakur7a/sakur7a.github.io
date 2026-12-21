import { test, expect } from "@playwright/test";

const DATA_LAB_POST = "2026-06-29/data-lab/";
const DECOMPOSITION_TITLE = "图层分解：1. 从 Qwen-Image-Layered 开始";

test("home page shows all articles in publication order", async ({ page, request }) => {
  await page.goto("./");
  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "跳转到内容" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toHaveCSS("text-decoration-line", "none");


  const navigation = page.getByRole("navigation", { name: "Blog navigation" });
  await expect(navigation.getByRole("link", { name: "Archive" })).toHaveAttribute("href", "/Blog/archive/");
  await expect(navigation.getByRole("link", { name: "About" })).toHaveAttribute("href", "/Blog/about/");
  await expect(navigation.getByRole("link", { name: "Search" })).toHaveAttribute("href", "/Blog/search/");
  await expect(navigation.getByRole("link", { name: "GitHub" })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "RSS" })).toHaveAttribute("href", "/Blog/feed.xml");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Homepage", exact: true })).toHaveAttribute("href", "/");
  await expect(footer.getByRole("link", { name: "GitHub", exact: true })).toHaveAttribute("href", "https://github.com/sakur7a");
  await expect(page).toHaveTitle("Sakura");
  await expect(page.getByRole("heading", { name: "Sakura", level: 1, exact: true })).toBeVisible();
  const favicon = "/Blog/assets/images/site/favicon.png";
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", favicon);
  await expect(await request.get(favicon)).toBeOK();
  await expect(page.getByText("记录技术、生活和一些长期有效的小想法", { exact: true })).toHaveCount(0);
  const list = page.getByRole("region", { name: "文章列表" });
  await expect(list.getByRole("heading").first()).toHaveText("两年前的自己");
  await expect(list.getByRole("link", { name: "随便写写", exact: true })).toHaveAttribute("href", "/Blog/2026-07-16/freely/");
  const dates = await list.locator("time").allTextContents();
  expect(dates).toEqual([...dates].sort().reverse());
  await expect(list.locator("img")).toHaveCount(0);

  const firstPost = list.locator(".post-list-item").first();
  const excerpt = firstPost.locator(".post-excerpt");
  await expect(excerpt).toHaveText(/^突然发觉自己快半年没有认真写过开发代码了/);
  await expect(excerpt).toHaveCSS("-webkit-line-clamp", "3");
  const readMore = firstPost.getByRole("link", { name: "Read more: 两年前的自己" });
  await expect(readMore).toHaveAttribute("href", "/Blog/2026-10-06/ai/");
  await expect(readMore).toHaveCSS("text-decoration-line", "none");
  await readMore.click();
  await expect(page.locator("#post-content > p:not(:has(.post-cover))").first()).toHaveText(/^突然发觉自己快半年没有认真写过开发代码了/);
  await expect(page.locator(".article-heading")).not.toContainText("ai 发展的一些感想");
});

test("theme toggle switches and persists the color mode", async ({ page }) => {
  await page.goto("./");

  const toggle = page.locator("#J_theme_toggle");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(toggle).toHaveAttribute("aria-label", "Switch to light mode");
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("a current post has its expected body and cover in link previews", async ({ page }) => {
  await page.goto("2026-07-16/freely/");

  await expect(page.getByRole("heading", { name: "随便写写" })).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /2026-07-16-freely\/cover\.webp$/);
  await expect(page.getByText("刚考完期末考，有点心烦，来审判下自己吧。图片是文山湖。")).toBeVisible();
  await expect(page.locator('#post-content img[src*="791350730a0e9bb6beac365f247886df.webp"]')).toBeVisible();
});

test("article images reserve centered proportional space before loading", async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.route("**/*", route => route.request().resourceType() === "image" ? route.abort() : route.continue());
  await page.goto("2026-05-14/lasagna/");
  const images = await page.locator("#post-content img").evaluateAll(nodes => nodes.map(img => {
    const box = img.getBoundingClientRect();
    const parent = img.parentElement.getBoundingClientRect();
    return {
      width: box.width, height: box.height, column: parent.width,
      offset: box.left + box.width / 2 - parent.left - parent.width / 2,
      ratio: Number(img.getAttribute("width")) / Number(img.getAttribute("height")),
    };
  }));
  expect(images.length).toBeGreaterThan(1);
  for (const { width, height, column, offset, ratio } of images) {
    expect(Math.abs(offset)).toBeLessThan(1);
    expect(width).toBeCloseTo(Math.min(column * (isMobile ? 0.96 : 0.86), ratio * (isMobile ? 844 * 0.6 : 500)), 0);
    expect(height).toBeCloseTo(width / ratio, 0);
  }
});

test("portrait screenshots fit the desktop viewport and open at original resolution", async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto("2026-07-16/freely/");

  const image = page.locator("#post-content img.post-image-portrait").first();
  const original = page.getByText("查看原图", { exact: true });
  const { width, height } = await image.boundingBox();
  expect(height / width).toBeCloseTo(2532 / 1170, 2);
  if (isMobile) {
    expect(height).toBeCloseTo(844 * 0.60, 0);
    await expect(original).toBeHidden();
    return;
  }

  expect(height).toBeCloseTo(500, 0);
  await expect(original).toHaveCSS("text-decoration-line", "none");
  await page.setViewportSize({ width: 1200, height: 700 });
  await expect.poll(async () => Math.round((await image.boundingBox()).height)).toBe(434);

  await original.focus();
  await original.press("Enter");
  const viewer = page.getByRole("dialog");
  const fullSize = viewer.locator(".pswp__img").first();
  await expect.poll(() => fullSize.evaluate(element => [element.naturalWidth, element.naturalHeight])).toEqual([1170, 2532]);
  await page.waitForFunction(() => window.pswp?.opener.isOpen);
  await viewer.getByRole("button", { name: /close/i }).click();
  await expect(viewer).toBeHidden();
  await image.click();
  await expect(viewer).toBeVisible();
});

test("about page displays text with its configured image available to link previews", async ({ page }) => {
  await page.goto("about.html", { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/Blog\/about\/$/);

  await expect(page.getByRole("heading", { name: "About", level: 1 })).toBeVisible();
  await expect(page.locator(".post-cover")).toHaveCount(0);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /wallhaven-k8kdqm-1778501257207\.png$/);
});

test("search finds a current post", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("link", { name: "Search" }).click();
  const query = page.getByRole("searchbox");
  await query.fill("图层分解 QWEN");
  await expect(page.getByRole("heading", { name: DECOMPOSITION_TITLE })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("找到 1 篇文章");
  await query.fill("认真写过开发代码");
  await expect(page.getByRole("heading", { name: "两年前的自己" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("找到 1 篇文章");
  await query.fill("ZZZnoSuchPost");
  await expect(page.getByRole("status")).toHaveText("没有找到匹配的文章。");
  await query.clear();
  await expect(page.getByRole("heading", { name: "两年前的自己" })).toBeVisible();
});

test("search results are linkable and open the original article", async ({ page }) => {
  await page.goto("search.html?q=Data+Lab", { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/Blog\/search\/\?q=Data\+Lab$/);
  await expect(page.getByRole("searchbox")).toHaveValue("Data Lab");
  await page.getByRole("searchbox").fill("图层分解");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page).toHaveURL(/\/Blog\/search\/\?q=/);
  await page.reload();
  await expect(page.getByRole("searchbox")).toHaveValue("图层分解");
  const result = page.getByRole("heading", { name: DECOMPOSITION_TITLE }).getByRole("link");
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/2026-07-15\/decomposition\/$/);
});

test("search finds and highlights a quoted phrase beyond the article excerpt", async ({ page }) => {
  const phrase = "现在可能是最关键的部分吧";
  await page.goto(`search/?q=${encodeURIComponent(`“${phrase}”`)}`);
  const results = page.locator(".post-list-item:visible");
  await expect(page.getByRole("status")).toHaveText("找到 1 篇文章");
  await expect(results.getByRole("heading")).toHaveText("随便写写");
  await expect(results.locator("mark")).toHaveText(phrase);

  const query = page.getByRole("searchbox");
  await query.fill("“最关键 部分吧”");
  await expect(page.getByRole("status")).toHaveText("没有找到匹配的文章。");
  await query.fill("ＱＷＥＮ图层");
  await expect(results.first().getByRole("heading")).toHaveText(DECOMPOSITION_TITLE);

  await query.clear();
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(results.first().getByRole("heading")).toHaveText("两年前的自己");
  await expect(results.locator("mark")).toHaveCount(0);
});

test("archive groups every published post and links to the categories", async ({ page, request, isMobile }) => {
  const searchIndex = await (await request.get("search.json")).json();
  await page.goto("archive.html?from=old#essays", { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/Blog\/archive\/\?from=old#essays$/);
  await expect(page.getByRole("heading", { name: "Archive", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle("Archive | Sakura");

  await expect(page.locator("#essays")).toContainText("随便写写");
  await expect(page.locator("#study")).toContainText("Data Lab");
  await expect(page.locator("#study")).toContainText("图层分解");
  const articleLinks = page.locator(".archive-list a");
  const links = await articleLinks.evaluateAll(items => items.map(item => item.getAttribute("href")));
  expect(new Set(links)).toEqual(new Set(searchIndex.map(({ url }) => url)));
  await expect(articleLinks.first()).toHaveCSS("text-decoration-line", "none");
  if (!isMobile) {
    await articleLinks.first().hover();
    await expect(articleLinks.first()).toHaveCSS("text-decoration-line", "none");
  }

  for (const list of await page.locator(".archive-list").all()) {
    const dates = await list.locator("time").allTextContents();
    expect(dates).toEqual([...dates].sort().reverse());
  }

  const categories = page.getByRole("navigation", { name: "文章分类" });
  await categories.getByRole("link", { name: /^学习/ }).click();
  await expect(page).toHaveURL(/#study$/);
});

test("Data Lab supports math and heading navigation", async ({ page }) => {
  await page.goto(DATA_LAB_POST);

  await expect(page.locator(".post-toc")).toBeAttached();
  await expect(page.locator("#post-toc-title")).toBeAttached();
  await expect(page.locator(".post-toc a", { hasText: "3. isTmax" })).toBeAttached();
  await expect(page.locator("#post-content .math-display .katex-html").first()).toBeVisible();
  const inline = page.locator("#post-content .math-inline .katex").first();
  await expect(inline).toBeVisible({ timeout: 15000 });
  const fontRatio = await inline.evaluate(element =>
    parseFloat(getComputedStyle(element).fontSize) / parseFloat(getComputedStyle(element.parentElement).fontSize)
  );
  expect(fontRatio).toBeCloseTo(1, 2);
  await expect(page.locator("#post-content .math-inline").first()).toHaveCSS("overflow-x", "visible");
  await expect(page.locator(".post-toc .katex-error")).toHaveCount(0);
});

test("long equations stay inside the article on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(DATA_LAB_POST);

  const inline = page.locator('#post-content .math-inline[data-latex*="2147483647 + 2147483648"]');
  await expect(inline).toBeVisible();
  const wideDisplay = page.locator('#post-content .katex-display[data-math-scrollable="true"]').first();
  await expect(wideDisplay).toBeAttached();
  expect(await wideDisplay.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
    return element.scrollLeft;
  })).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the complement proof keeps its equations and copy controls inside one callout", async ({ page }) => {
  await page.goto(DATA_LAB_POST);
  const proof = page.locator("#post-content").getByRole("note");
  await expect(proof.locator(".callout-title")).toHaveText("补码原理证明");
  await expect(proof.getByText("证毕。", { exact: true })).toBeVisible();
  await expect(proof.locator(".katex-display")).toHaveCount(10);
  const underbrace = proof.locator("p").filter({ hasText: "这里的" }).locator(".math-inline").first();
  await expect(underbrace).toHaveAttribute("data-math-scrollable", "false");
  await expect(underbrace).toHaveCSS("overflow-x", "visible");
  await expect(underbrace).not.toHaveAttribute("tabindex", "0");

  await page.evaluate(() => {
    window.copiedProofEquation = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.copiedProofEquation = text; } },
    });
  });
  const copy = proof.getByRole("button", { name: "复制 LaTeX 公式" }).first();
  const equation = await copy.getAttribute("data-latex");
  expect(equation).toContain(String.raw`\equiv 0 \pmod{2^n}`);
  const [control, panel] = await Promise.all([copy.boundingBox(), proof.boundingBox()]);
  expect(control.x + control.width).toBeLessThanOrEqual(panel.x + panel.width);
  await copy.click();
  await expect.poll(() => page.evaluate(() => window.copiedProofEquation)).toBe(equation);

  await page.setViewportSize({ width: 320, height: 740 });
  await expect(underbrace).toHaveAttribute("data-math-scrollable", "false");
  const longEquation = proof.locator('.math-display[data-latex*="underbrace"]').nth(1).locator('.katex-display');
  await expect(longEquation).toHaveAttribute('data-math-scrollable', 'true');
  expect(await longEquation.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
    return element.scrollLeft;
  })).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("post formulas expose copy buttons for latex source", async ({ page }) => {
  await page.goto(DATA_LAB_POST);
  await page.waitForSelector(".math-copy-button", { timeout: 15000 });

  const copyButtons = page.locator(".math-copy-button");
  expect(await copyButtons.count()).toBeGreaterThan(10);
  await expect(copyButtons.first()).toHaveAttribute("data-latex", /^\$\$[\s\S]+\$\$$/);

  await page.evaluate(() => {
    window.__copiedLatex = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (value) => { window.__copiedLatex = value; } }
    });
  });
  const latex = await copyButtons.first().getAttribute("data-latex");
  await copyButtons.first().click();
  await expect.poll(() => page.evaluate(() => window.__copiedLatex)).toBe(latex);
});

test("post toc highlights the section currently being read", async ({ page, isMobile }) => {
  await page.goto(DATA_LAB_POST);
  const toc = page.locator(".post-toc");
  const links = toc.getByRole("navigation", { name: "文章目录" });

  const summary = toc.locator("summary");
  await expect(links).toBeHidden();
  await expect(toc).toHaveCSS("position", "fixed");
  await expect(summary).toHaveAccessibleName("文章目录");
  await summary.click();
  await expect(links).toBeVisible();
  await summary.press("Escape");
  await expect(links).toBeHidden();
  await summary.click();
  if (isMobile) {
    await toc.getByRole("link", { name: "2. tmin", exact: true }).click();
    await expect(page.getByRole("heading", { name: "2. tmin", exact: true })).toBeInViewport();
    await expect(links).toBeHidden();
    return;
  }

  await expect(links).toBeVisible();
  await toc.getByRole("link", { name: "2. tmin", exact: true }).click();
  await expect(links).toBeVisible();
  const section = page.getByRole("heading", { name: "3. isTmax", exact: true });
  await section.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 80));
  await expect(toc.getByRole("link", { name: "3. isTmax", exact: true })).toHaveAttribute("aria-current", "location");
});

test("post toc includes level-one sections without duplicating the post title", async ({ page }) => {
  await page.goto("2026-07-15/decomposition/");

  const tocLabels = await page.locator(".post-toc a").allTextContents();
  expect(tocLabels).toContain("一、背景");
  expect(tocLabels).toContain("二、发展");
  expect(tocLabels).not.toContain(DECOMPOSITION_TITLE);
  const nested = page.locator(".post-toc nav > ul > li > ul > li > ul > li > a");
  await expect(nested.filter({ hasText: "3.1.1 RGBA-VAE" })).toHaveCount(1);
});

test("the reading column uses even leading and separates paragraphs with space", async ({ page }) => {
  await page.goto("2026-07-15/decomposition/");

  const typography = await page.locator("#post-content > p").evaluateAll((paragraphs) =>
    paragraphs.slice(0, 2).map(paragraph => {
      const { fontFamily, fontSize, lineHeight, marginBlockEnd, textAlign, textIndent } = getComputedStyle(paragraph);
      return { fontFamily, fontSize, lineHeight, marginBlockEnd, textAlign, textIndent };
    })
  );
  expect(typography).toHaveLength(2);
  expect(typography[0]).toEqual(typography[1]);
  const style = typography[0];
  expect(style.fontFamily).toContain("Inter Variable");
  expect(parseFloat(style.fontSize)).toBeGreaterThanOrEqual(17);
  expect(parseFloat(style.lineHeight) / parseFloat(style.fontSize)).toBeCloseTo(1.75, 2);
  expect(parseFloat(style.marginBlockEnd)).toBeGreaterThanOrEqual(17);
  expect(style.textAlign).toBe("start");
  expect(style.textIndent).toBe("0px");
});

test("post toc sits to the left of the article body on wide screens", async ({ page, isMobile }) => {
  test.skip(isMobile, "wide-screen placement only");
  for (const width of [1216, 1440, 1600]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(DATA_LAB_POST);

    const toc = page.locator(".post-toc");
    const before = await page.locator("#post-content").boundingBox();
    await toc.locator("summary").click();
    const tocBox = await toc.locator("nav").boundingBox();
    expect(tocBox.x).toBeLessThanOrEqual(32);
    expect(await page.locator("#post-content").boundingBox()).toEqual(before);
    const contentBox = await page.locator("#post-content").boundingBox();
    expect(tocBox).not.toBeNull();
    expect(contentBox).not.toBeNull();
    expect(tocBox.x + tocBox.width).toBeLessThan(contentBox.x);
    expect(tocBox.x).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("desktop toc brings the final section into view at the end of the article", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop scrollable sidebar only");
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto("2026-07-15/decomposition/");
  await page.locator(".post-toc summary").click();
  const nav = page.locator(".post-toc nav");
  const last = nav.getByRole("link").last();
  await expect(nav).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(last).toHaveAttribute("aria-current", "location");
  await expect.poll(() => nav.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

test("Data Lab renders markdown tables", async ({ page }) => {
  await page.goto(DATA_LAB_POST);

  const table = page.getByRole("table").first();
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "x XOR y" })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(5);
});

test.describe("static reading", () => {
  test.use({ javaScriptEnabled: false });

  test("the feed of articles and the native table of contents work without JavaScript", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("link", { name: DECOMPOSITION_TITLE, exact: true }).click();
    await page.locator(".post-toc summary").click();
    await page.getByRole("link", { name: "二、发展" }).click();
    await expect(page.getByRole("heading", { name: "二、发展" })).toBeInViewport();
    await page.goto("2026-06-29/data-lab.html", { waitUntil: "commit" });
    await expect(page).toHaveURL(/2026-06-29\/data-lab\/$/);
    await expect(page.locator("#post-content .math-display .katex-html").first()).toBeVisible();
    await expect(page.locator("#post-content .math-inline .katex-html").first()).toBeVisible();
  });
});
