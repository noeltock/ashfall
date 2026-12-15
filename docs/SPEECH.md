# Speech drafts

Ashfall can align two timed speech readings and draft English suggestions without changing a workspace, a source file or a typed caption. It works without models or an account. Reports are proposals for a filmmaker or an agent to listen to in context. Agreement between two readings is not verification.

## Compare existing readings

Use SRT or WebVTT with times relative to the same recording. The second reading should be in the same language as the first. English suggestions belong in their separate file. This command does not translate text by itself.

```sh
ashfall speech compare --primary first.srt --second independent.vtt \
  --english english-draft.srt --output comparison.draft.json
```

Each primary cue retains its original text and timing. Every overlapping second cue and English cue appears alongside it. Split or merged cues can appear in several rows. Cues that overlap nothing remain in the unmatched lists. Merely touching end times do not overlap. Out of order cues retain their supplied order. Case and whitespace differences are ignored when comparing text. Punctuation differences remain disagreements. Timing overlap does not prove the words correspond.

Every output cue and report is marked as a draft. Supplied English is not language detected or quality verified. Malformed blocks, empty cues, reversed timings and nonfinite times fail explicitly. Existing output files are never replaced, including symlinks. Choose a new report name for another attempt. This tool does not install subtitles in a cut or render them.

## Get an independent second pass

Use a separate recognizer, such as a locally installed Parakeet runner, or a speaker who can listen to the recording. Ashfall offers a file exchange rather than installing or bundling that runner. Nothing is uploaded or executed by the request command.

```sh
ashfall speech request --primary first.srt --audio interview.wav \
  --language uk --output speech-request.json
```

Give the request and its matching audio to the runner you select. The request contains the first reading, an audio filename and SHA-256, the first reading SHA-256, instructions and a response example. It does not copy the audio or include its absolute location. Ask the runner to listen independently first, then compare readings and suggest English with uncertainties visible. Check its model identity, terms, hardware needs and language support separately. No Parakeet model or integration is bundled.

The response is JSON with schema `ashfall.speech.response.v1`, the unchanged `primary_sha256`, a `runner` naming the model and revision, a `second_reading` list and optionally an `english_suggestions` list with `translation_language` set to `en`. Each cue has numeric `start` and `end` in seconds and nonempty `text`. The request includes a complete fictional response example. Even a response claiming verification is treated as draft material.

```sh
ashfall speech compare --primary first.srt --response speech-response.json \
  --output comparison.draft.json
```

Changing the first subtitle file makes an old response stale. Recreate the request and get another response rather than transplanting its checksum. The audio hash lets the runner check it received the right recording. Ashfall cannot prove that an external runner listened, used the named model or produced a genuinely independent reading.

## Optional local whisper.cpp

Supply an already installed `whisper-cli` and an existing model file. No weights, runtimes or GPU packages are downloaded. Inference uses CPU only, two threads by default and low process priority when `nice` is available. WAV input is the simplest choice. Input formats otherwise depend on the installed whisper.cpp build. Video conversion is outside this command.

```sh
ashfall speech whisper --audio interview.wav --model models/multilingual.bin \
  --language uk --output first-pass
ashfall speech whisper --audio interview.wav --model models/multilingual.bin \
  --language uk --translate --output english-pass
ashfall speech compare --primary first-pass/reading.draft.srt \
  --second independent.vtt --english english-pass/reading.draft.srt \
  --output comparison.draft.json
```

Use a multilingual model that supports the source language for English translation. An English-only model cannot supply that translation. A second invocation of the same recognizer is not evidence of an independent second reading. Review model and runtime distribution terms before sharing any model. The underlying options are documented in the [whisper.cpp CLI guide](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/README.md).

The whisper output directory must be new. It holds `reading.draft.srt`, `runner.log` and a draft receipt containing model and audio hashes. A failed run or timeout preserves partial files and its log for inspection. Use a new directory to retry. `--threads`, `--timeout` and `--executable` let an operator select bounded local execution. Tests use a mocked executable and do not measure recognition or translation quality.

## Optional terminology hints

Supply a JSON object mapping phrases to contextual hints through `compare --terms terms.json`. For example, a hint for `bank` could say `Check whether the speaker means a river edge or a financial institution`. Matching is case insensitive with word boundaries. Hints appear beside the original cue and never substitute words automatically. Removing a terminology file leaves existing captions untouched.

## Verify a result

Listen through each disagreement and unmatched interval with the original recording. Check negation, names, numbers, speaker turns and ambiguous terminology, including a counterexample where a hint does not apply. Play English suggestions against the recording before adopting them. Keep a draft label until a suitable speaker has checked them. Preserve hand edits when copying any suggestion into a film. The synthetic automated checks establish exchange, timing alignment and file safety, rather than multilingual model quality or contextual playback quality.
