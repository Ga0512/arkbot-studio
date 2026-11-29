"""report.py — stage reports (system Python; the Blender side has the same format).

Same shape as 3d-assisted-illustration's ia.verify.Report: a list of asserts with static
labels plus free-form values, written as JSON. Two levels: a FAIL blocks the stage's gate,
a WARN is shown to the agent and the human but does not block.
"""
import json
import os
import time


class Report:
    def __init__(self, name, path):
        self.name, self.path = name, path
        self.data = {"name": name, "time": time.strftime("%Y-%m-%dT%H:%M:%S"), "asserts": []}

    def put(self, key, value):
        self.data[key] = value

    def check(self, label, ok, detail="", warn_only=False):
        ok = bool(ok)
        level = "pass" if ok else ("warn" if warn_only else "fail")
        self.data["asserts"].append({"label": label, "ok": ok, "level": level, "detail": detail})
        tag = {"pass": "PASS", "warn": "WARN", "fail": "FAIL"}[level]
        print(f"R2S | {tag} {label}" + (f"  [{detail}]" if detail not in ("", None) else ""), flush=True)
        return ok

    def graded(self, label, value, warn, fail, detail="", higher_is_better=False):
        """PASS inside `warn`, WARN between `warn` and `fail`, FAIL beyond `fail`."""
        if higher_is_better:
            ok, soft = value >= warn, value >= fail
        else:
            ok, soft = value <= warn, value <= fail
        if ok:
            return self.check(label, True, detail)
        return self.check(label, False, detail, warn_only=soft)

    @property
    def failed(self):
        return [a["label"] for a in self.data["asserts"] if a["level"] == "fail"]

    @property
    def warned(self):
        return [a["label"] for a in self.data["asserts"] if a["level"] == "warn"]

    def write(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self.data["summary"] = {"asserts": len(self.data["asserts"]), "failed": len(self.failed),
                                "warned": len(self.warned)}
        with open(self.path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(self.data, f, ensure_ascii=False, indent=1, default=str)
        return self.path
