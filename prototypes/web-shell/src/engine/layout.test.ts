import test from "node:test";
import assert from "node:assert/strict";
import {
  dotWindow,
  DENSITY, MIN_FIT_HEIGHT, PAGER_HEIGHT, STANDARD_SIZE, fitArea, fitHeight, fitRows, rowPitch, clampPage, dropIndex, gridCapacity, pageAfterChange, pageCount,
  pageLabel, pageOfIndex, pageStart, planPages, rebasePage, wheelStep,
} from "./layout.ts";

// The standard container (386x272) minus header, padding and the glass margin leaves roughly this body area.
const standardBody = { width: 362, height: 196 };

test("capacity depends on the usable area, not on a fixed 12", () => {
  const small = gridCapacity({ width: 240, height: 120 }, "grid", "comfortable");
  const standard = gridCapacity(standardBody, "grid", "comfortable");
  const large = gridCapacity({ width: 900, height: 700 }, "grid", "comfortable");
  assert.ok(small.perPage < standard.perPage && standard.perPage < large.perPage);
  assert.equal(standard.perPage, standard.cols * standard.rows);
  assert.notEqual(standard.perPage, 12);
});

test("capacity changes with density and view mode", () => {
  const area = { width: 420, height: 300 };
  const compact = gridCapacity(area, "grid", "compact").perPage;
  const comfortable = gridCapacity(area, "grid", "comfortable").perPage;
  const large = gridCapacity(area, "grid", "large").perPage;
  assert.ok(compact > comfortable && comfortable > large);
  const list = gridCapacity(area, "list", "comfortable");
  assert.equal(list.cols, 1);
  assert.equal(list.perPage, list.rows);
  assert.ok(list.rows > gridCapacity(area, "grid", "comfortable").rows);
});

test("capacity is logical-pixel based, so every DPI scale gives the same result", () => {
  const logical = { width: 362, height: 196 };
  for (const scale of [1, 1.25, 1.5, 2, 3]) {
    const physical = { width: logical.width * scale, height: logical.height * scale };
    // The host reports CSS pixels (physical / scale); the plan must not change.
    const css = { width: physical.width / scale, height: physical.height / scale };
    assert.deepEqual(gridCapacity(css, "grid", "comfortable"), gridCapacity(logical, "grid", "comfortable"));
  }
});

test("a tiny or zero area still yields one slot, never zero or NaN", () => {
  for (const area of [{ width: 0, height: 0 }, { width: -5, height: 10 }, { width: NaN, height: NaN }]) {
    const c = gridCapacity(area, "grid", "large");
    assert.equal(c.perPage, 1);
    assert.equal(c.cols, 1);
  }
});

test("virtual pages are created as items are added and removed", () => {
  const area = standardBody;
  const per = gridCapacity(area, "grid", "comfortable").perPage;
  assert.deepEqual([planPages(0, area, "grid", "comfortable").pages, planPages(per, area, "grid", "comfortable").pages], [1, 1]);
  assert.equal(planPages(per, area, "grid", "comfortable").showPager, false);
  const two = planPages(per + 1, area, "grid", "comfortable");
  assert.equal(two.pages, Math.ceil((per + 1) / two.perPage));
  assert.ok(two.pages >= 2);
  assert.equal(two.showPager, true);
  assert.ok(two.perPage <= per, "the pager steals height, so the page never holds more slots");
  const many = planPages(two.perPage * 3 + 1, area, "grid", "comfortable");
  assert.equal(many.pages, 4);
  assert.equal(planPages(two.perPage * 3, area, "grid", "comfortable").pages, 3);
  // Removing items collapses the extra page again and never leaves an empty one.
  assert.equal(planPages(per, area, "grid", "comfortable").pages, 1);
});

test("example from the brief: 12 slots give pages of 1-12, 13-24, 25-36", () => {
  const perPage = 12;
  const ranges = [0, 1, 2].map((p) => [pageStart(p, perPage) + 1, pageStart(p, perPage) + perPage]);
  assert.deepEqual(ranges, [[1, 12], [13, 24], [25, 36]]);
  assert.equal(pageCount(36, perPage), 3);
  assert.equal(pageCount(37, perPage), 4);
  assert.equal(pageCount(0, perPage), 1);
});

test("no page is ever empty: pages === ceil(total / perPage) for any size", () => {
  for (let total = 0; total <= 200; total += 7) {
    for (const width of [200, 362, 640]) {
      for (const height of [120, 196, 480]) {
        const p = planPages(total, { width, height }, "grid", "comfortable");
        assert.equal(p.pages, Math.max(1, Math.ceil(total / p.perPage)));
        assert.ok(total === 0 || (p.pages - 1) * p.perPage < total);
      }
    }
  }
});

test("the grid never overflows the area, with or without pager", () => {
  for (const mode of ["grid", "list"] as const) {
    for (const density of Object.keys(DENSITY) as Array<keyof typeof DENSITY>) {
      const d = DENSITY[density];
      for (const total of [3, 40, 300]) {
        for (const area of [{ width: 330, height: 150 }, { width: 362, height: 196 }, { width: 700, height: 500 }]) {
          const p = planPages(total, area, mode, density);
          const cell = mode === "list" ? d.rowH : d.tileH;
          const used = p.rows * cell + (p.rows - 1) * d.gap + (p.showPager ? PAGER_HEIGHT : 0);
          // One row is always allowed even when the area is too small; otherwise it must fit.
          assert.ok(p.rows === 1 || used <= area.height, `${mode}/${density}/${total} overflows ${area.height}: ${used}`);
          assert.ok(p.cols * d.tileMinW + (p.cols - 1) * d.gap <= area.width || p.cols === 1);
        }
      }
    }
  }
});

test("resizing keeps the page that contains the first visible item", () => {
  const firstVisible = pageStart(2, 8); // third page of 8
  assert.equal(firstVisible, 16);
  assert.equal(rebasePage(firstVisible, 12), 1);
  assert.equal(rebasePage(firstVisible, 4), 4);
  assert.equal(rebasePage(0, 50), 0);
});

test("pages clamp after removals and size changes", () => {
  assert.equal(pageAfterChange(5, 13, 12), 1);
  assert.equal(pageAfterChange(1, 12, 12), 0);
  assert.equal(pageAfterChange(3, 0, 12), 0);
  assert.equal(clampPage(-4, 3), 0);
  assert.equal(clampPage(99, 3), 2);
  assert.equal(pageOfIndex(23, 12), 1);
  assert.equal(pageOfIndex(24, 12), 2);
});

test("dropIndex returns the final slot for moves forward, backward, before and after", () => {
  assert.equal(dropIndex(5, 2, false), 2); // 5 -> before item 2
  assert.equal(dropIndex(5, 2, true), 3); // 5 -> after item 2
  assert.equal(dropIndex(1, 4, false), 3); // 1 -> before item 4 (shifts back by one)
  assert.equal(dropIndex(1, 4, true), 4);
  assert.equal(dropIndex(3, 3, false), 3); // dropping on itself is a no-op
  assert.equal(dropIndex(3, 3, true), 3);
  assert.equal(dropIndex(0, 13, true), 13); // across pages
});

test("dropIndex mirrors the server's remove-then-insert semantics", () => {
  const apply = (list: string[], from: number, index: number) => {
    const copy = [...list];
    const [item] = copy.splice(from, 1);
    copy.splice(Math.min(Math.max(index, 0), copy.length), 0, item);
    return copy;
  };
  const list = "abcdefgh".split("");
  for (let from = 0; from < list.length; from++) {
    for (let target = 0; target < list.length; target++) {
      for (const after of [false, true]) {
        const result = apply(list, from, dropIndex(from, target, after));
        const expected = [...list];
        const [moving] = expected.splice(from, 1);
        const anchor = expected.indexOf(list[target]);
        if (list[target] === moving) { assert.deepEqual(result, list); continue; }
        expected.splice(after ? anchor + 1 : anchor, 0, moving);
        assert.deepEqual(result, expected, `from ${from} target ${target} after ${after}`);
      }
    }
  }
});

test("wheel navigation ignores tiny deltas and single pages", () => {
  assert.equal(wheelStep(0, 100, 1), 0);
  assert.equal(wheelStep(0, 10, 3), 0);
  assert.equal(wheelStep(0, 100, 3), 1);
  assert.equal(wheelStep(0, -100, 3), -1);
  assert.equal(wheelStep(-80, 20, 3), -1);
});

test("page label and standard size", () => {
  assert.equal(pageLabel(0, 3), "1 / 3");
  assert.equal(pageLabel(2, 3), "3 / 3");
  assert.deepEqual(STANDARD_SIZE, { width: 400, height: 288 });
});

// Header 44 + borders 2 + item paddings 16: what the panel measures around the item area (Liquid Glass 3.2).
const CHROME = 62;

test("3.2 frame classes: two full rows fit with and without the pager; the 3.1 size keeps four columns", () => {
  for (const [w, h, cols] of [[336, 272, 3], [400, 288, 4], [488, 376, 5]] as const) {
    const area = { width: w - 2 - 24, height: h - CHROME };
    const one = planPages(1, area, "grid", "comfortable");
    const many = planPages(100, area, "grid", "comfortable");
    assert.equal(one.cols, cols);
    assert.ok(many.rows >= 2, `${w}×${h} keeps at least two rows with the pager`);
  }
  assert.equal(planPages(100, { width: 386 - 26, height: 272 - CHROME }, "grid", "comfortable").cols, 4);
});

test("adaptive height: every item on one page, asked to the host without a limit of its own", () => {
  const spec = DENSITY.comfortable;
  const width = 400 - 26;
  const cols = gridCapacity({ width, height: 0 }, "grid", spec).cols;
  assert.equal(cols, 4);
  const one = CHROME + spec.tileH;
  const two = one + rowPitch("grid", spec);
  assert.equal(fitHeight(4, width, "grid", spec, CHROME), Math.max(MIN_FIT_HEIGHT, one));
  assert.equal(fitHeight(5, width, "grid", spec, CHROME), two);
  assert.equal(fitHeight(40, width, "grid", spec, CHROME), one + 9 * rowPitch("grid", spec));
  assert.equal(fitHeight(0, width, "grid", spec, CHROME), null, "the empty state keeps the frame");
  assert.equal(fitHeight(1, width, "list", spec, CHROME), MIN_FIT_HEIGHT);
});

test("adaptive pages: the fifth item opens a row, not a page; pages only when the screen has no more room", () => {
  const spec = DENSITY.comfortable;
  const width = 400 - 26;
  const plan = (total: number, grant?: { wanted: number; granted: number }) =>
    planPages(total, { width, height: fitArea(fitHeight(total, width, "grid", spec, CHROME)!, grant, CHROME) }, "grid", spec);
  const ask = (n: number) => fitHeight(n, width, "grid", spec, CHROME)!;
  assert.deepEqual([plan(4).pages, plan(4).showPager], [1, false]);
  // Just added: the last answer (four items, all granted) must not open a page while the host answers.
  assert.deepEqual([plan(5, { wanted: ask(4), granted: ask(4) }).pages, plan(5, { wanted: ask(4), granted: ask(4) }).rows], [1, 2]);
  // Room for three rows and the pager: 40 items need pages, whole rows.
  const limit = CHROME + 3 * rowPitch("grid", spec) - spec.gap + PAGER_HEIGHT;
  const limited = plan(40, { wanted: ask(40), granted: limit });
  assert.deepEqual([limited.rows, limited.pages, limited.showPager], [3, 4, true]);
  // Removing items until they fit: the pager goes away at once.
  assert.equal(plan(8, { wanted: ask(40), granted: limit }).showPager, false);
});

test("rows before paging: the container stops at the chosen rows and the rest goes to pages", () => {
  const spec = DENSITY.comfortable;
  const width = 400 - 26;
  for (const mode of ["grid", "list"] as const)
    for (const rows of [2, 4, 8]) {
      const cols = mode === "list" ? 1 : 4;
      const at = (n: number) => {
        const wanted = fitHeight(n, width, mode, spec, CHROME, rows)!;
        return planPages(n, { width, height: fitArea(wanted, undefined, CHROME) }, mode, spec, rows);
      };
      assert.deepEqual([at(rows * cols).pages, at(rows * cols).rows], [1, rows], `${mode} ${rows}: full`);
      assert.deepEqual([at(rows * cols + 1).pages, at(rows * cols + 1).rows, at(rows * cols + 1).showPager], [2, rows, true], `${mode} ${rows}: one more`);
      assert.equal(fitRows(rows * cols + 1, width, mode, spec), rows + 1);
      assert.equal(fitHeight(500, width, mode, spec, CHROME, rows), Math.max(MIN_FIT_HEIGHT, CHROME + rows * rowPitch(mode, spec) - spec.gap + PAGER_HEIGHT));
    }
});

test("page dots: all up to five, then a window of five with smaller ends", () => {
  assert.deepEqual(dotWindow(0, 4).map((d) => d.page), [0, 1, 2, 3]);
  assert.ok(dotWindow(0, 5).every((d) => !d.edge));
  const first = dotWindow(0, 6);
  assert.deepEqual(first.map((d) => d.page), [0, 1, 2, 3, 4]);
  assert.deepEqual(first.map((d) => d.edge), [false, false, false, false, true]);
  const last = dotWindow(5, 6);
  assert.deepEqual(last.map((d) => d.page), [1, 2, 3, 4, 5]);
  assert.deepEqual(last.map((d) => d.edge), [true, false, false, false, false]);
  const mid = dotWindow(3, 7);
  assert.deepEqual(mid.map((d) => d.page), [1, 2, 3, 4, 5]);
  assert.ok(mid[0].edge && mid[4].edge && mid.some((d) => d.page === 3));
});
