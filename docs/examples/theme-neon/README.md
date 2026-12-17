# Neon

A dark theme pack for [Cojudge](https://github.com/cojudge/cojudge): cyan,
magenta and electric green on near-black, with a matching code-editor theme.

## Install

```bash
cojudge plugin install cojudge/theme-neon
```

Or pick it in Cojudge's **Explore** tab (Plugins → Explore → Themes).
From a Cojudge checkout you can also install the copy in
`docs/examples/theme-neon`.

Then choose **Neon** in the theme menu (or on the Plugins page, "Use theme").
No restart is needed.

## Files

- `cojudge-plugin.json` — manifest, `kind: "theme"`
- `theme.json` — palette variables plus the Monaco theme

`theme.json` is data only. Nothing here is executable, and values are
validated by Cojudge before they reach the page.

## Make your own

Copy this repo, change `id`, `name` and the colours. See
[`docs/PLUGINS.md`](https://github.com/cojudge/cojudge/blob/main/docs/PLUGINS.md#theme-plugins)
for the variable list and the editor theme format.

## License

MIT — see [LICENSE](LICENSE).
