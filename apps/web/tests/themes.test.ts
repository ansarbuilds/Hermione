import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast, deriveTheme, presets, readThemeFile, readable, themeFile, themeVariables } from "../lib/themes";

test("every preset reads well on both sides", () => {
  for (const theme of presets) {
    for (const mode of ["light", "dark"] as const) {
      const v = themeVariables({ preset: theme.id }, mode);
      const ground = theme[mode].ground;
      assert.ok(contrast(v["--ink"]!, ground) >= 7, `${theme.id} ${mode} ink`);
      assert.ok(contrast(v["--ink-soft"]!, ground) >= 4.5, `${theme.id} ${mode} soft ink`);
      assert.ok(contrast(v["--ink-faint"]!, ground) >= 4.5, `${theme.id} ${mode} faint ink`);
      assert.ok(contrast(v["--accent-text"]!, theme[mode].surface) >= 4.5, `${theme.id} ${mode} accent text`);
      assert.ok(contrast(v["--on-accent"]!, v["--accent"]!) >= 3, `${theme.id} ${mode} text on accent`);
    }
  }
});

test("no theme brings back purple gradients or glow blobs", () => {
  for (const theme of presets) {
    const v = themeVariables({ preset: theme.id }, "light");
    assert.equal(v["--accent-2"], v["--accent"]);
    assert.equal(v["--orb-1"], "transparent");
    assert.equal(v["--noise-opacity"], "0");
  }
});

test("a person's accent is used, and kept readable", () => {
  const v = themeVariables({ preset: "stone", accent: "#ffd400" }, "light");
  assert.equal(v["--accent"], "#ffd400");
  assert.ok(contrast(v["--accent-text"]!, presets[0]!.light.surface) >= 4.5);
  assert.equal(v["--on-accent"], "#0b0b0d");
});

test("a picture behind the app turns the frame to glass", () => {
  const plain = themeVariables({ preset: "stone" }, "light");
  const wall = themeVariables({ preset: "stone", wallpaper: { dim: 0.3, blur: 18 } }, "light");
  assert.match(wall["--surface"]!, /^rgba/);
  assert.equal(plain["--wall-dim"], "0");
  assert.equal(wall["--wall-dim"], "0.3");
  assert.equal(wall["--wall-blur"], "18px");
});

test("readable() darkens a pale colour until it passes", () => {
  assert.ok(contrast(readable("#99aabb", "#ffffff"), "#ffffff") >= 4.5);
});

test("a theme survives being saved to a file and read back", () => {
  const mine = deriveTheme(presets[0]!, "Night shift", "#e4572e", "custom-1");
  const back = readThemeFile(themeFile(mine), "custom-1");
  assert.equal(back.name, "Night shift");
  assert.equal(back.light.accent, "#e4572e");
  assert.deepEqual(back.dark, mine.dark);
});

test("a bad theme file says what's wrong", () => {
  assert.throws(() => readThemeFile("nope"), /isn't JSON/);
  assert.throws(() => readThemeFile(JSON.stringify({ hermioneTheme: 1, name: "X", light: {}, dark: {} })), /light side's “ground”/);
  const faint = JSON.parse(themeFile(presets[0]!));
  faint.light.ink = "#f0efea";
  assert.throws(() => readThemeFile(JSON.stringify(faint)), /too faint/);
});

test("high contrast puts every text colour at 7:1 or better", () => {
  for (const preset of presets) {
    for (const mode of ["light", "dark"] as const) {
      const vars = themeVariables({ preset: preset.id, high: true }, mode);
      for (const name of ["--ink", "--ink-soft", "--ink-faint", "--accent-text"]) {
        assert.ok(contrast(vars[name]!, vars["--bg"]!) >= 7, `${preset.id} ${mode} ${name} ${vars[name]} on ${vars["--bg"]}`);
      }
    }
  }
});
