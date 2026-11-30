#!/usr/bin/env python3
"""
`mlx_lm.lora` made to fit Hermione's long examples on a 16 GB Mac.

Every example starts with the app's full tool list (about 7,500 tokens), and
only the final answer is graded (mask_prompt). Stock mlx-lm runs into two walls:

- It scores every position against the whole vocabulary (Qwen3.5 has ~248k
  words): ~8 GB of scores per example that it then throws away.
- Qwen3.5's linear-attention layers have no trainable GPU kernel, so training
  steps through the sequence one token at a time and keeps every step's state
  for the backward pass: ~1 MB per token per layer.

So the loss reads everything before the last TAIL tokens with the fast kernel
and no gradients, keeps the model's state, and trains only on the tail (the
answer and what leads into it). That is truncated backpropagation: the adapters
learn how to answer after reading the prompt, not how the prompt itself is
read. Measure the result with eval.py as usual.

    python3 mlx_lora_tail.py --config runs/air8/lora_config.yaml
"""
import os
import sys
from functools import partial

import mlx.core as mx
import mlx.nn as nn
import mlx_lm.lora as lora
import mlx_lm.tuner.trainer as trainer

TAIL = int(os.environ.get("HERMIONE_TAIL", "256"))


def parts(model):
    lm = getattr(model, "language_model", model)
    body = lm.model
    if lm.args.tie_word_embeddings:
        return body, body.embed_tokens.as_linear
    return body, lm.lm_head


def frozen(cache):
    """Cut the prefix's state out of the gradient graph."""
    for c in cache:
        if isinstance(getattr(c, "keys", None), mx.array):
            c.keys, c.values = mx.stop_gradient(c.keys), mx.stop_gradient(c.values)
        elif isinstance(getattr(c, "cache", None), list):
            c.cache = [None if x is None else mx.stop_gradient(x) for x in c.cache]
    return cache


def tail_loss(model, batch, lengths):
    inputs = batch[:, :-1]
    targets = batch[:, 1:]
    body, head = parts(model)
    total = targets.shape[1]
    cut = max(0, total - TAIL)
    if cut:
        cache = model.make_cache()
        was = model.training
        model.eval()  # fast kernels for the prefix
        body(inputs[:, :cut], cache=cache)
        if was:
            model.train()
        hidden = body(inputs[:, cut:], cache=frozen(cache))
    else:
        hidden = body(inputs)
    wanted = targets[:, cut:]
    steps = mx.arange(cut + 1, total + 1)[None]
    mask = (steps >= lengths[:, 0:1]) & (steps <= lengths[:, 1:])
    ce = nn.losses.cross_entropy(head(hidden), wanted) * mask
    ntoks = mask.sum()
    return ce.astype(mx.float32).sum() / ntoks, ntoks


if __name__ == "__main__":
    lora.train = partial(trainer.train, loss=tail_loss)
    sys.argv = ["mlx_lm.lora", *sys.argv[1:]]
    lora.main()
