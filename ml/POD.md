# Training Hermione's models on a RunPod pod

Step-by-step guide for one training day. It is written so a person or an AI
coding agent (for example Antigravity) can follow it start to finish. The
script that does the work is [`runpod.sh`](runpod.sh); this page covers
everything around it.

**Budget:** about $2–6 on a Community Cloud RTX 4090 (~$0.34/hour, about 6
hours). Stop once you've spent $10.

## Rules for whoever runs this

1. **Never copy the signing key to the pod.** That means
   `~/.hermione-license/private.pem`, any `*.pem` and `updater.key`. Signing
   happens on the owner's Mac afterwards (step 8).
2. **Don't paste tokens into files, commits, chat logs or screenshots.** The
   Hugging Face token goes only into the pod's terminal as an environment
   variable.
3. **Don't change the training files on the pod.** If a run fails, stop, write
   down the error, and fix it in the repository (commit and push). Then run the
   updated files again.
4. **Terminate the pod when you're done or stuck.** It bills every hour, even
   when idle.
5. **Don't publish a model that missed the pass mark.** The script refuses on
   its own; don't work around it, for example by lowering `MIN_EXACT`.

## What you get

Four models, each a single `.gguf` file:

| File | What it is | Needs |
| --- | --- | --- |
| `hermione-2b-Q4_K_M.gguf` | Hermione AI, small (the recommended one) | 8 GB Mac |
| `hermione-2b-web-Q4_K_M.gguf` | Hermione AI + Web, small | 8 GB Mac |
| `hermione-4b-Q4_K_M.gguf` | Hermione AI, larger | 16 GB Mac |
| `hermione-4b-web-Q4_K_M.gguf` | Hermione AI + Web, larger | 16 GB Mac |

You also get `ml/out/models.src.json`, the list the app downloads from, which
the owner signs on their Mac.

## 1. Before you start (owner, once)

- **RunPod account with at least $10 of credit.** (runpod.io)
- **Optional, recommended: Hugging Face.** Create an empty **model** repository,
  e.g. `yourname/hermione-models`. Then create a token with **Write** access
  (Settings → Access Tokens). With these, the script uploads the files for you;
  without them, you download the files from the pod by hand.
- **The training files.** The GitHub repository is private, so pick one:
  - **A. Upload a zip (simplest).** On the Mac, run:
    ```bash
    git -C ~/Projects/Hermione archive --format=zip -o ~/Desktop/hermione-ml.zip HEAD ml
    ```
  - **B. Clone with a token.** Create a GitHub fine-grained token with
    **read-only Contents** access to this repository only, and delete it
    afterwards.

## 2. Create the pod

In RunPod, go to **Pods → Deploy**:

- **Cloud:** Community Cloud.
- **GPU:** 1 × RTX 4090 (24 GB). If none is free, an L40S (48 GB, ~$0.79/hour)
  also works.
- **Template:** RunPod PyTorch 2.x (CUDA 12).
- **Container disk:** 80 GB. The four trained models, the tools and the
  downloads need about 50 GB, so leave room. Skip the network volume; it
  bills monthly.
- Click **Deploy**, wait until it shows Running, then **Connect → Jupyter Lab**.
- Open **File → New → Terminal**.

## 3. Put the files on the pod

**A. Zip:** drag `hermione-ml.zip` into Jupyter's file panel (it lands in
`/workspace`), then run:

```bash
cd /workspace && python3 -m zipfile -e hermione-ml.zip .
```

**B. Clone:** run the following. It asks for a username (anything) and a
password (paste the token).

```bash
cd /workspace && git clone https://github.com/ansarbuilds/Hermione.git && cd Hermione
```

From here on, run every command from the folder that contains `ml/`
(`/workspace` for A, `/workspace/Hermione` for B).

## 4. Check the GPU

```bash
nvidia-smi
```

It should list one RTX 4090 (or the GPU you picked) with about 24 GB of memory.

## 5. Quick test run (about 5–15 minutes)

```bash
QUICK=1 bash ml/runpod.sh
```

This uses tiny data and skips the pass mark. It only proves everything installs,
downloads, trains, exports and scores. It ends with `== Done`. Low scores here
are expected.

Then clear its output so the real run starts clean:

```bash
rm -rf ml/out/runs ml/out/hermione-*.gguf ml/out/entries.jsonl ml/out/models.src.json
```

Keep `ml/out/base-*.gguf` and `ml/out/llama.cpp`; they save time in the real
run.

## 6. The real run (about 6 hours)

If you're using Hugging Face, put in your own repository and token:

```bash
export HF_REPO=yourname/hermione-models HF_TOKEN=hf_yourtoken
```

Start the run so it keeps going even if the browser tab closes:

```bash
nohup bash ml/runpod.sh > ml/out/run.log 2>&1 &
```

Watch progress, pressing Ctrl+C to stop watching (training keeps going):

```bash
tail -f ml/out/run.log
```

Each model goes through the same five stages, shown as `== hermione-2b: …`
headers:

1. scoring the untrained base model;
2. training;
3. exporting;
4. scoring the trained model against the pass mark;
5. uploading.

**Pass mark:** the model must get 85% of 600 test requests it never saw exactly
right. If one misses, the run stops with "below the pass mark", and nothing is
published. Copy the last ~60 lines of `ml/out/run.log`, terminate the pod, and
bring the log back for a fix.

**Running low on money?** Train only the small models:

```bash
SIZES=2b nohup bash ml/runpod.sh > ml/out/run.log 2>&1 &
```

## 7. Collect the results, then terminate the pod

When the log ends with `== Done`:

- Download `ml/out/models.src.json` (right-click → Download in Jupyter).
- Also download `ml/out/run.log` and the `ml/out/runs/*/trained.json` score
  reports.
- **Without Hugging Face:**
  - Download the four `ml/out/hermione-*.gguf` files (1–3 GB each).
  - Upload them somewhere public over https, for example a GitHub release on
    a public repository or Hugging Face.
  - In `models.src.json`, replace each `REPLACE-with-…` address with the real
    one.

Then in RunPod, click **Stop**, then **Terminate**. Check the billing page shows
nothing still running.

## 8. Sign and publish (owner, on the Mac)

```bash
cd ~/Projects/Hermione && node scripts/license.mjs sign-manifest ~/Downloads/models.src.json models.json
```

```bash
gh release upload "$(gh release view --json tagName -q .tagName)" models.json
```

Pro users then see the models in **Settings → Assistant** and can download them.
Delete the GitHub token from step 1B if you made one.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `CUDA out of memory` | Use a bigger GPU (L40S), or train the small models only with `SIZES=2b` |
| A Hugging Face download fails (404) for a base model | The model moved. Note which one and stop; the address is set in `ml/runpod.sh` (`base_model`, `base_gguf`) and needs fixing in the repository |
| `pip` errors installing `unsloth` | Start a fresh pod with a newer RunPod PyTorch template and run again |
| `llama-server didn't start` | Read `ml/out/server.log`; often the export didn't finish. Check disk space with `df -h` |
| `below the pass mark` | Expected sometimes. Save the log, terminate, and fix the data in the repository |
| Disk full | Delete `ml/out/runs/*/merged` folders of models already exported, or start with a 100 GB disk |

Everything else about the training kit is in [`README.md`](README.md) and
[`../docs/ai-assistant.md`](../docs/ai-assistant.md).
