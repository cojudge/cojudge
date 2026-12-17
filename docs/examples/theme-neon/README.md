# Neon

A dark theme pack for [Cojudge](https://github.com/cojudge/cojudge): cyan,
magenta and electric green on near-black, with a matching code-editor theme.

## Install

```bash
cojudge plugin install cojudge/theme-neon   # once published
cojudge plugin install ./docs/examples/theme-neon   # from a checkout
```

Then pick **Neon** in the theme menu (or on the Plugins page, "Use theme").

## Files

- `cojudge-plugin.json` — manifest, `kind: "theme"`
- `theme.json` — palette variables plus the Monaco theme

`theme.json` is data only. Nothing here is executable, and values are
validated by Cojudge before they reach the page.

## Make your own

Copy this folder, change `id`, `name` and the colours. See
[`docs/PLUGINS.md`](../../PLUGINS.md#theme-plugins) for the variable list and
the editor theme format.
