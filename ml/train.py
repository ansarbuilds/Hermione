#!/usr/bin/env python3
"""
Fine-tune a small open model to drive Hermione's tools (LoRA, Unsloth + TRL).

    python3 train.py --model unsloth/Qwen3.5-2B --data data --out runs/q35-2b
    python3 train.py --model Qwen/Qwen3-4B-Instruct-2507 --out runs/q3-4b

Only the assistant turns are trained on; the system prompt (workspace
context) and the user's words are context. Saves the LoRA adapter and a
merged 16-bit model ready for export_gguf.sh.
"""
import argparse
import json
from pathlib import Path


def load(path):
    rows = [json.loads(line) for line in open(path, encoding="utf-8")]
    for row in rows:
        row.pop("meta", None)
        for message in row["messages"]:
            for call in message.get("tool_calls", []) or []:
                # Chat templates expect arguments as an object; keep them so.
                if isinstance(call["function"]["arguments"], str):
                    call["function"]["arguments"] = json.loads(call["function"]["arguments"])
    return rows


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--model", default="unsloth/Qwen3.5-2B")
    p.add_argument("--data", default="data")
    p.add_argument("--out", default="runs/hermione")
    p.add_argument("--epochs", type=float, default=2)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--rank", type=int, default=32)
    p.add_argument("--batch", type=int, default=8)
    p.add_argument("--accum", type=int, default=2)
    p.add_argument("--max-len", type=int, default=8704)  # each example carries the full tool list, ~8k tokens
    p.add_argument("--full-precision", action="store_true", help="Train in 16-bit instead of 4-bit QLoRA (needs more memory)")
    args = p.parse_args()

    from unsloth import FastLanguageModel
    from unsloth.chat_templates import train_on_responses_only
    from datasets import Dataset
    from trl import SFTConfig, SFTTrainer

    model, tokenizer = FastLanguageModel.from_pretrained(args.model, max_seq_length=args.max_len, load_in_4bit=not args.full_precision)
    text_tokenizer = getattr(tokenizer, "tokenizer", tokenizer)
    model = FastLanguageModel.get_peft_model(
        model,
        r=args.rank,
        lora_alpha=args.rank,
        lora_dropout=0,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth",
        random_state=7,
    )

    def render_all(path):
        # Render chat templates in Python before Dataset.from_list so PyArrow
        # doesn't union nested tool/message dicts and pad them with null keys.
        return Dataset.from_list([
            {"text": text_tokenizer.apply_chat_template(row["messages"], tools=row["tools"], tokenize=False)}
            for row in load(path)
        ])

    data = Path(args.data)
    train = render_all(data / "train.jsonl")
    val = render_all(data / "val.jsonl")

    trainer = SFTTrainer(
        model=model,
        tokenizer=text_tokenizer,
        train_dataset=train,
        eval_dataset=val,
        args=SFTConfig(
            output_dir=args.out,
            dataset_text_field="text",
            dataset_num_proc=1,
            max_length=args.max_len,
            per_device_train_batch_size=args.batch,
            gradient_accumulation_steps=args.accum,
            num_train_epochs=args.epochs,
            learning_rate=args.lr,
            lr_scheduler_type="cosine",
            warmup_ratio=0.03,
            logging_steps=10,
            eval_strategy="steps",
            eval_steps=200,
            save_steps=400,
            bf16=True,
            optim="adamw_8bit",
            report_to="none",
            seed=7,
        ),
    )
    # Learn to write the answer, not to predict the prompt. Markers are Qwen's
    # (ChatML, Qwen2.5/3/3.5); change them for other families such as Gemma.
    trainer = train_on_responses_only(trainer, instruction_part="<|im_start|>user\n", response_part="<|im_start|>assistant\n", num_proc=1)
    trainer.train()

    model.save_pretrained(f"{args.out}/adapter")
    tokenizer.save_pretrained(f"{args.out}/adapter")
    model.save_pretrained_merged(f"{args.out}/merged", tokenizer, save_method="merged_16bit")
    print(f"Saved adapter and merged model in {args.out}")


if __name__ == "__main__":
    main()
