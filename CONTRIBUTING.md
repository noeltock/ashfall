# Contributing to Ashfall

Start with the [practice film](README.md#try-a-film). Describe an editing problem in terms of the footage, the intended moment and what happened on screen. A ten-second fictional reproduction is often the most useful contribution.

## Working locally

Use Python 3.10 or later, uv, FFmpeg with FFprobe, and Node 22.12 or later for frontend changes.

```sh
uv sync --locked
uv run --locked ashfall doctor
uv run --locked ashfall demo
```

For an interface change, read the [design guide](docs/DESIGN.md). The server uses browser-native modules until a build exists. Rebuild after editing if you use the built UI.

```sh
npm ci
uv run --locked npm run check
npm run build
```

Stop a server you started with Control-C. Use a new practice folder for destructive test cases. Keep real footage, chat exports, project databases, model weights, personal paths and private screenshots outside commits, reports and CI.

## A useful pull request

1. Explain what a filmmaker can now do. Include the smallest reproduction and the checks you actually ran.
2. Preserve saved edits and workspace compatibility. A changed suggestion should be reversible. Include a recovery path with any storage change.
3. Exercise the changed behavior. Play playback changes through a transition, check subtitles and the encoded export, and try a narrow desktop window. Use generated material for screenshots.
4. Keep optional models optional. Document input format, resource requirements, limitations and source of weights. Prefer an [external adapter](docs/ARCHITECTURE.md) for organization-specific behavior.

Use the [security reporting instructions](SECURITY.md) for sensitive findings. Code contributions use the [project licence](LICENSE). Original guides and editing knowledge use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
