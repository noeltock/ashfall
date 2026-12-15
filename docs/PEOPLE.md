# People

People is optional local editing assistance for known consenting team members. It organises imported timecoded face and voice tracks, including speech behind the camera. It starts off in each workspace. It never captures a camera, monitors a live feed, downloads a model or calls an external service.

The first version accepts supplied vectors and tracks. It does not extract faces or voices from media. No additional dependency, model, weights or licence is bundled. CPU cosine matching needs memory proportional to the supplied tracks and enrolled references. Track imports are limited to 8 MB and 1000 rows. Keep all supplied material inside the selected workspace and assess the licence and consent for any separate extraction tool yourself.

## Local workflow

Enable the capability in an existing workspace and import a JSON file held inside it.

```sh
ashfall people enable --workspace ./film
ashfall people import --workspace ./film --source ./film/tracks.json
```

The JSON has a single `tracks` array. Each track has a unique `id`, an imported `shot` ID, `start` and `end` in seconds within that shot, and a `kind` of `face` or `voice`. A supplied `vector` is an array of finite numbers with a nonzero norm and a `model` identifier. Without a vector, the track remains available for manual review. Do not mix incompatible embedding spaces under the same model ID. There is no image, URL, model path or outside-reference field. Symlinks leading outside the workspace are refused.

Enroll a reference only from an already imported workspace track. Both flags are required. This records the filmmaker's assertion that the person is a consenting team member and the identity has been checked. The software cannot establish consent itself. The fictional example uses Mira.

```sh
ashfall people enroll --workspace ./film --person mira --name Mira \
  --track voice-reference --consenting-team --confirm
ashfall people match --workspace ./film
ashfall people lanes --workspace ./film
```

Matching compares only vectors of the same kind, model ID and dimension. Scores are cosine similarities, not probabilities. The defaults require a score of at least 0.85 and a lead of at least 0.05 over another enrolled person. Use `--threshold` and `--margin` to tune these for evaluated supplied vectors. A close tie or low score stays unknown. Even a strong result is an unconfirmed suggestion. A lane remains unnamed until a person confirms it.

```sh
ashfall people review --workspace ./film --track voice-candidate --person mira --confirm
ashfall people review --workspace ./film --track unidentified --unknown --confirm
```

Review never enrolls a new reference. Enrollment is a separate explicit action. Matching preserves confirmed reviews, including an explicit unknown decision. Reimporting identical tracks preserves reviews. A changed track requires a new ID. Tracks, reference vectors, names and reviews stay in the workspace SQLite database. Back up the whole workspace with the editor stopped. Lane output omits vectors.

```sh
ashfall people disable --workspace ./film
ashfall people status --workspace ./film
```

Disabling hides People lanes and refuses import, matching, enrollment and review. It preserves the local records for re-enabling. Films, captions, saved revisions and exports do not depend on People and remain available. This command surface does not rewrite cuts or captions or add browser lanes automatically. Unknown residents and other people stay unnamed. No arbitrary external identity reference can be enrolled.
