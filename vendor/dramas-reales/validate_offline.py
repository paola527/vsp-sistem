"""Offline script validation; never imports generation providers."""
import json
import re
import sys

def validate(script):
    if not isinstance(script, dict):
        raise ValueError("Invalid script")
    meta = script.get("metadata")
    scenes = script.get("scenes")
    if not isinstance(meta, dict) or not isinstance(scenes, list) or not scenes:
        raise ValueError("Missing metadata or scenes")
    if meta.get("aspect_ratio") not in ("9:16", "16:9", "1:1", "4:3", "3:4"):
        raise ValueError("Invalid aspect ratio")
    chars = meta.get("characters", [])
    labels = [c["label"] for c in chars]
    if len(set(labels)) != len(labels):
        raise ValueError("Duplicate characters")
    total = 0
    for i, scene in enumerate(scenes, 1):
        if type(scene.get("scene")) is not int or scene["scene"] != i:
            raise ValueError("Invalid scene sequence")
        duration = scene.get("duration", "")
        if not isinstance(duration, str) or not re.fullmatch(r"[1-9][0-9]*s", duration):
            raise ValueError("Invalid duration")
        total += int(duration[:-1])
        if not set(scene.get("characters_in_scene", [])).issubset(labels):
            raise ValueError("Unknown character")
        for field in ("media_prompt", "motion_prompt"):
            if not isinstance(scene.get(field), str) or not scene[field].strip():
                raise ValueError("Missing " + field)
    return {"scenes": len(scenes), "seconds": total, "frames": total * 30, "providerCalls": 0}

if __name__ == "__main__":
    try:
        print(json.dumps(validate(json.load(sys.stdin))))
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(2)
