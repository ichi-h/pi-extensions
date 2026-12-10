# pi-extensions

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

A Bun workspace for Pi Coding Agent packages. Each package lives under `packages/` and declares its Pi resources in the `pi` field of its `package.json`.

## Development

With [Bun](https://bun.com/) installed, run:

```bash
bun install --frozen-lockfile
bun test
```

The optional `nix develop` shell provides the development tools. Install [Pi](https://pi.dev/) separately to load the extensions.

## Packages

- [`@ichi-h/pi-auto-router`](packages/pi-auto-router/README.md): Routes prompts to chat models using rules in `settings.json`. Automatic thinking effort can be enabled separately.

## License

This project is licensed under the [MIT License](LICENSE). Copyright © 2026 ichi-h.
