# Accessibility

What the compiler does for every page, what is left to whoever writes the page, and what is known to fall short.

**Target:** the markup and styles the compiler writes meet [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA. **How it is held:** every shipped example and
conformance page goes through axe-core in Chromium, in light and dark, at a desktop and a phone width, on every change (`test/a11y.test.ts`).
No outside auditor has checked it, and an automatic check finds only some kinds of fault. No test with people who use a screen reader has been run yet.

## What every page has

- **Structure.** One `main`, headings in the order they were written, each with an id a link can name, table headers marked as headers, and the page's language.
- **Reading order** is the order of the source, on every screen size.
- **Pictures of data have words.** A chart carries a description and its numbers as a table under "Data". A diagram's description names its boxes, arrows and groups.
- **Colour is not the only cue.** A status keeps its word, a line in a chart has its own dashes, and bars and slices have a legend and a table.
- **Contrast** of at least 4.5:1 for text in every palette, light and dark. An `@accent` or a brand colour that would fall below it is not used, or is moved.
- **Keyboard.** Every link and control can be reached and shows where the focus is. A box that scrolls sideways takes the focus too. The contents bar can be skipped.
- **No motion, no time limits, no sound**, and no script unless the page is built with `--shell`.
- **Zoom and small screens.** The page works at 360 px wide, which is a 1280 px window at 355%, with no sideways scrolling of the page.
- **High contrast mode** keeps the outlines of figures and tables; charts keep their own colours, on their own background.

## What the writer has to do

- Say what a picture shows in its description, not that it is a picture.
- Write link text that says where the link goes.
- Go down one heading level at a time (`lede check` warns).
- Set `@lang` when the page is not in English, so that a screen reader reads it in the right language.
- Check anything inside an `=html` block. The compiler cleans it but does not judge it.

## Known limits

- The words the compiler adds itself ("Data", "Contents", "Note") are in English on a page in any language.
- The bars of a grouped bar chart and the slices of a donut differ by colour alone inside the drawing; the legend and table carry the rest.
- `--artifact` output is part of another page, so the page's language and direction are the host's to set.
- Print has no tagged-PDF support beyond what the browser gives.

Something that does not work for you is a bug: [open an issue](https://github.com/lede-lang/lede/issues) with the page's `.lede` source and the tools you use.
