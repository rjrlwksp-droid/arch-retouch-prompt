# Contributors

- [@rjrlwksp-droid](https://github.com/rjrlwksp-droid) maintains the architectural workflow, generator, review checks and local studio.
- [@gongnyang](https://github.com/gongnyang) (kimsh-1) authored the upstream palette sets and photographic vocabulary used in the [adapted data](references/gongnyang/palettes.json). Credit is for this source material. Architectural decisions, tests and release responsibility stay with this project.

## Third-party notices

The [two upstream fixtures](tests/upstream/gongnyang) are exact source files for the offline provenance tests. Their six file-specific patches were imported with the original author names, author dates and upstream co-author trailers. The import uses the verified GitHub no-reply alias for the author and records the original commit URL in each message. Paths and patch subjects identify their local test-only purpose. No runtime component reads the upstream instructions. See the [source checks](tests/test_upstream.py) and [MIT notice](references/gongnyang/LICENSE).

The L1–L9 values and selected lighting and perspective phrases come from [look-presets.md](https://github.com/gongnyang/gongnyang-prompt-kit/blob/fb5f75f2f6dbaaa649464dc089f573bea4a9ebf1/skills/image-prompt/references/look-presets.md) and [photo-vocab.md](https://github.com/gongnyang/gongnyang-prompt-kit/blob/fb5f75f2f6dbaaa649464dc089f573bea4a9ebf1/skills/image-prompt/references/photo-vocab.md) at `fb5f75f2f6dbaaa649464dc089f573bea4a9ebf1`. The Korean labels, architectural applications and opt-in controls are local adaptations. The [MIT copyright and permission notice](references/gongnyang/LICENSE) accompanies those portions.

The [Codex Fleet image runner](https://github.com/gongnyang/codex-fleet/blob/dc4d724d3c978077e406b4b3f0811bb0157094ad/runners/codex_imagegen_runner.py) inspired the separate explicit command for multi-image delivery. Our implementation uses a sequential queue, isolated run identifiers, scoped inputs and no retry. The upstream MIT notice applies to the upstream material only.
