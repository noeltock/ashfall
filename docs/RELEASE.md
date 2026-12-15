# Source alpha

The first release line is 0.1.0a1. Install from a checkout with [the quick start](../README.md#try-a-film). The [Apple silicon launcher](DESKTOP.md) is a local build prototype. A signed download is a separate milestone.

| Environment | Coverage |
| --- | --- |
| Apple silicon macOS | Local Python editor, muted Chromium playback, isolated wheel and headless launcher worker |
| macOS 15 with Python 3.12 and Ubuntu 24.04 with Python 3.10 | [Hosted checks](https://github.com/noeltock/ashfall/actions/workflows/check.yml) for unit tests, UI build, package contents, fresh install, export and transfer |
| Windows, mobile and remote servers | Untested. The browser editor targets a local desktop. |

The default exercise needs no account or weights. Optional model runners and extraction tools need their own installations and checks. Automated tests of exchange formats and masks do not establish model accuracy. The app prepares media up to 1920 pixels per axis. Export uses those copies. A project transfer may re-encode them. Keep the camera originals.

## Upgrade or recover

1. Stop the project and copy **the entire workspace** to a separate location. Note your current Git revision.
2. Update the checkout and run `uv sync --locked`. If you have a frontend build, use `npm ci` and `npm run build` too.
3. Open the copy first. Play a saved cut, check typed cues and narration, then export and reopen it.
4. If you need to roll back, open an untouched backup in the previous version. See [storage and recovery](../FIELD.md#storage-and-recovery) for database snapshots.

## Maintainer checks

Use a fresh checkout of the intended revision. Run the [contributor checks](../CONTRIBUTING.md), verify the hosted matrix on that revision, and inspect the packages.

```sh
uv build --out-dir dist/packages
uv run --locked python scripts/check_distribution.py dist/packages
gitleaks git --redact
```

Before publishing, confirm which photographs and practice clips may be distributed and record their terms in [the notices](../THIRD_PARTY_NOTICES.md). The current set is for local review. The README cover is a still only and must stay out of the practice footage. The four clips in `practice/checksums.json` are silent. Check every frame and track before accepting a replacement.

Use a new output folder per version. The package checker prints SHA-256 values. Check every new image, dependency notice, optional download and example manually. Install the wheel outside the tree, generate a practice workspace with a space in its path and reopen offline. Try an alternate opening, export it, transfer it and restore a backup. Keep release evidence free of personal paths and material.

For a public desktop download, build from a reviewed tag, inventory bundled licences, sign and notarize, verify Gatekeeper on another Mac, and observe a new editor complete the first exercise without terminal help. Record setup time, playback, audio, upgrade and recovery results. Distribute only after the release decision.
