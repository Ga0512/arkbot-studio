"""camera.py — fit the Blender camera to a reference photo from annotated landmarks (system Python).

World frame: metres, Z up, floor at z=0, the camera at (0, 0, h) and the room's long axis
along +Y. Annotations live in 03_project/landmarks.json, one block per reference:

    "ref_01": {
      "model": "level" | "free" | "auto",       level: no pitch/roll, framing by lens shift
                                                 (perspective-corrected architectural photos);
                                                 free: principal point at the centre, pitch/roll fitted
      "lines":  {"x": [...], "y": [...], "z": [...]},   segments parallel to world axes, each
                                                 [u1, v1, u2, v2] or "#id" from `r2s lines`
      "floor_rows": [{"name", "axis": "y", "spacing": 0.30, "points": [[u, v], ...]}]
                                                 consecutive floor joints (grout lines) along an axis
      "heights": [{"name", "bottom": [u, v], "top": [u, v], "height": 0.74, "basis": "..."}]
                                                 a vertical from a floor contact up to a known height
      "points": [{"name", "uv": [u, v], "xyz": [x, y, z]}]   known 3-D points (e.g. from another photo)
      "circles": [{"name", "center": [u, v], "a": px, "b": px}]
                                                 a horizontal circle (table top) seen as an ellipse with
                                                 semi-axes a (horizontal) and b (vertical): for a level camera
                                                 b/a = (v_c - v_h)/f, so it fixes f without any size assumption
    }

Every landmark becomes a residual in pixels; scipy's least_squares (soft-L1) fits
f, cx, cy, h, yaw (+ pitch, roll). The result, camera.json, holds the Blender camera
(lens, sensor, shift, location, rotation), RMS and max residual per landmark group, and the
assumptions that fixed the scale. Metric scale always comes from an assumption (a known
height or spacing): the report names it, so it can be revisited.

`detect_lines` finds segments with OpenCV, groups them into vanishing-point families and
draws them numbered, so the agent can cite "#id" in landmarks.json after looking at the image.
"""
import math
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from .project import Project, read_json, write_json
from .report import Report

AXES = {"x": np.array([1.0, 0, 0]), "y": np.array([0, 1.0, 0]), "z": np.array([0, 0, 1.0])}
GATES = dict(rms_warn=2.0, rms_fail=5.0, max_warn=6.0, max_fail=15.0)   # pixels


# ------------------------------------------------------------------ camera model
def _rot(axis, ang):
    axis = axis / np.linalg.norm(axis)
    K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


def basis(yaw, pitch, roll):
    """Camera right, up, forward in world coordinates. yaw>0 turns right (toward +X),
    pitch>0 looks up, roll>0 rotates the image clockwise."""
    r, u, f = np.array([1.0, 0, 0]), np.array([0, 0, 1.0]), np.array([0, 1.0, 0])
    R = _rot(f, roll)
    r, u = R @ r, R @ u
    R = _rot(r, pitch)
    u, f = R @ u, R @ f
    R = _rot(np.array([0, 0, 1.0]), -yaw)
    return R @ r, R @ u, R @ f


class Cam:
    def __init__(self, f, cx, cy, h, yaw=0.0, pitch=0.0, roll=0.0):
        self.f, self.cx, self.cy, self.h = f, cx, cy, h
        self.yaw, self.pitch, self.roll = yaw, pitch, roll
        self.r, self.u, self.fw = basis(yaw, pitch, roll)
        self.C = np.array([0.0, 0.0, h])

    def project(self, P):
        d = np.asarray(P, float) - self.C
        z = d @ self.fw
        return np.array([self.cx + self.f * (d @ self.r) / z, self.cy - self.f * (d @ self.u) / z])

    def ray(self, uv):
        xn, yn = (uv[0] - self.cx) / self.f, -(uv[1] - self.cy) / self.f
        return self.r * xn + self.u * yn + self.fw

    def on_plane(self, uv, z0=0.0):
        d = self.ray(uv)
        if abs(d[2]) < 1e-9:
            return None
        t = (z0 - self.C[2]) / d[2]
        return self.C + t * d if t > 0 else None

    def vp(self, D):
        """Homogeneous image vanishing point of world direction D."""
        return np.array([self.f * (D @ self.r) + self.cx * (D @ self.fw),
                         -self.f * (D @ self.u) + self.cy * (D @ self.fw), D @ self.fw])


def _seg_resid(cam, seg, D):
    p1 = np.array([seg[0], seg[1], 1.0]); p2 = np.array([seg[2], seg[3], 1.0])
    m = (p1 + p2) / 2
    l = np.cross(m, cam.vp(D))
    n = math.hypot(l[0], l[1])
    return float(l @ p1 / n) if n > 1e-12 else 0.0


# ------------------------------------------------------------------ fitting
def _resolve_lines(lines, detected):
    out = {}
    for ax, segs in (lines or {}).items():
        out[ax] = []
        for s in segs:
            if isinstance(s, str) and s.startswith("#"):
                out[ax].append(detected[int(s[1:])])
            else:
                out[ax].append([float(x) for x in s])
    return out


def residuals(cam, L, detail=False):
    res, info = [], []
    for ax, segs in L["lines"].items():
        for i, s in enumerate(segs):
            r = _seg_resid(cam, s, AXES[ax])
            res.append(r); info.append(("lines", f"{ax}[{i}]", abs(r)))
    for row in L.get("floor_rows", []):
        ax = "xyz".index(row.get("axis", "y"))
        z0 = row.get("z", 0.0)
        pts = [p for p in row["points"]]
        idx = [p[2] if len(p) > 2 else k for k, p in enumerate(pts)]
        W = [cam.on_plane(p[:2], z0) for p in pts]
        if any(w is None for w in W):
            res += [50.0] * (2 * len(pts)); info += [("floor_rows", row.get("name", "row"), 50.0)] * len(pts)
            continue
        s = np.array([w[ax] for w in W])
        k = np.array(idx, float)
        sign = 1.0 if s[-1] >= s[0] else -1.0
        s0 = float(np.mean(s - sign * k * row["spacing"]))
        for w, kk, p in zip(W, k, pts):
            q = w.copy(); q[ax] = s0 + sign * kk * row["spacing"]
            e = cam.project(q) - np.array(p[:2])
            res += list(e); info.append(("floor_rows", f"{row.get('name', 'row')}[{int(kk)}]", float(np.hypot(*e))))
    for hgt in L.get("heights", []):
        b = cam.on_plane(hgt["bottom"], hgt.get("z", 0.0))
        if b is None:
            res += [50.0, 50.0]; info.append(("heights", hgt["name"], 50.0)); continue
        e = cam.project(b + np.array([0, 0, hgt["height"]])) - np.array(hgt["top"])
        res += list(e); info.append(("heights", hgt["name"], float(np.hypot(*e))))
    for pt in L.get("points", []):
        e = cam.project(pt["xyz"]) - np.array(pt["uv"])
        res += list(e); info.append(("points", pt["name"], float(np.hypot(*e))))
    for c in L.get("circles", []):
        hz = cam.vp(np.array([0, 1.0, 0]))             # horizon height at the circle: level camera -> cy
        vh = cam.cy if abs(hz[2]) < 1e-9 else hz[1] / hz[2]
        e = c["b"] - c["a"] * (c["center"][1] - vh) / cam.f
        res.append(e); info.append(("circles", c["name"], abs(float(e))))
    return (np.array(res), info) if detail else np.array(res)


def _vp_from_segments(segs):
    """Least-squares intersection of image lines (homogeneous)."""
    A = []
    for s in segs:
        l = np.cross([s[0], s[1], 1.0], [s[2], s[3], 1.0])
        A.append(l / math.hypot(l[0], l[1]))
    _, _, vt = np.linalg.svd(np.array(A))
    v = vt[-1]
    return v[:2] / v[2] if abs(v[2]) > 1e-9 else None


def choose_model(L, W, H):
    if L.get("model", "auto") != "auto":
        return L["model"]
    z = L["lines"].get("z", [])
    if not z:
        return "level"
    tilt = max(abs(math.degrees(math.atan2(s[2] - s[0], s[3] - s[1]))) % 180 for s in z)
    tilt = min(tilt, 180 - tilt)
    return "level" if tilt < 0.6 else "free"


def fit(L, W, H, allow_yaw=True):
    """Least-squares camera. Parsimony: a yaw that is not significant (|yaw| < 2 sigma) is
    dropped and the fit repeated, because yaw and the horizontal lens shift trade off almost
    perfectly in a one-point-perspective photo."""
    cam, model, names = _fit(L, W, H, allow_yaw)
    if "yaw" in names and abs(cam.yaw) < 2 * cam.std.get("yaw", 0.0):
        cam2, model2, names2 = _fit(L, W, H, False)
        cam2.note = f"yaw {math.degrees(cam.yaw):.2f} +- {math.degrees(cam.std['yaw']):.2f} deg not significant: fixed at 0"
        return cam2, model2, names2
    cam.note = ""
    return cam, model, names


def _fit(L, W, H, allow_yaw=True):
    from scipy.optimize import least_squares
    model = choose_model(L, W, H)
    has_x = bool(L["lines"].get("x")) and allow_yaw
    vp = _vp_from_segments(L["lines"]["y"]) if len(L["lines"].get("y", [])) >= 2 else None
    cx0, cy0 = (vp if vp is not None and model == "level" else (W / 2, H / 2))
    h0 = 1.5
    names = ["f", "h"] + (["cx", "cy"] if model == "level" else ["pitch", "roll"]) + (["yaw"] if has_x or (model == "free" and allow_yaw) else [])
    x0 = {"f": 1.1 * max(W, H), "h": h0, "cx": cx0, "cy": cy0, "pitch": 0.0, "roll": 0.0, "yaw": 0.0}

    def make(x):
        p = dict(x0); p.update(dict(zip(names, x)))
        if model == "free":
            p["cx"], p["cy"] = W / 2, H / 2
        return Cam(p["f"], p["cx"], p["cy"], p["h"], p["yaw"], p["pitch"], p["roll"])

    best = None
    for f0 in (0.7, 1.1, 1.6, 2.4):                    # a few focal starts; keep the best
        x0["f"] = f0 * max(W, H)
        sol = least_squares(lambda x: residuals(make(x), L), [x0[n] for n in names], loss="soft_l1", f_scale=2.0,
                            bounds=([0.2 * max(W, H), 0.2] + [-np.inf] * (len(names) - 2),
                                    [10 * max(W, H), 50.0] + [np.inf] * (len(names) - 2)))
        if best is None or sol.cost < best.cost:
            best = sol
    cam = make(best.x)
    m, n = best.fun.size, best.x.size
    std = {}
    try:
        cov = np.linalg.inv(best.jac.T @ best.jac) * (2 * best.cost / max(1, m - n))
        std = {k: float(np.sqrt(max(0.0, cov[i, i]))) for i, k in enumerate(names)}
    except np.linalg.LinAlgError:
        pass
    cam.std = std
    return cam, model, names


# ------------------------------------------------------------------ outputs
def blender_params(cam, W, H, model, sensor=36.0):
    big = max(W, H)
    return {"lens": round(cam.f * sensor / big, 4), "sensor_width": sensor, "sensor_fit": "AUTO",
            "shift_x": round((W / 2 - cam.cx) / big, 5), "shift_y": round((cam.cy - H / 2) / big, 5),
            "location": [0.0, 0.0, round(cam.h, 4)],
            "rotation_euler_deg": [round(90 + math.degrees(cam.pitch), 4), round(math.degrees(cam.roll), 4),
                                   round(-math.degrees(cam.yaw), 4)],
            "resolution": [W, H]}


def overlay(ref_path, cam, L, info, out, grid=1.0):
    im = Image.open(ref_path).convert("RGB")
    W, H = im.size
    dr = ImageDraw.Draw(im, "RGBA")
    # floor grid (every `grid` m) within the visible floor
    pts = [cam.on_plane((u, v)) for u in np.linspace(0, W, 9) for v in np.linspace(cam.cy + 5, H, 9)]
    pts = [p for p in pts if p is not None]
    if pts:
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        x0, x1 = math.floor(min(xs)), math.ceil(max(xs)); y0, y1 = math.floor(min(ys)), math.ceil(min(max(ys), 25))
        for x in np.arange(x0, x1 + 1e-6, grid):
            a, b = cam.project([x, max(y0, 0.5), 0]), cam.project([x, y1, 0])
            dr.line([tuple(a), tuple(b)], fill=(0, 255, 255, 110), width=1)
        for y in np.arange(max(y0, 1), y1 + 1e-6, grid):
            a, b = cam.project([x0, y, 0]), cam.project([x1, y, 0])
            dr.line([tuple(a), tuple(b)], fill=(0, 255, 255, 110), width=1)
    hz = cam.vp(np.array([0, 1.0, 0]))
    if abs(hz[2]) > 1e-9:
        u, v = hz[:2] / hz[2]
        dr.ellipse([u - 6, v - 6, u + 6, v + 6], outline=(255, 0, 255, 255), width=2)
    if abs(cam.pitch) < 1e-6 and abs(cam.roll) < 1e-6:
        dr.line([(0, cam.cy), (W, cam.cy)], fill=(255, 0, 255, 160), width=1)
    for ax, segs in L["lines"].items():
        col = {"x": (255, 80, 80, 255), "y": (80, 255, 80, 255), "z": (80, 160, 255, 255)}[ax]
        for s in segs:
            dr.line([(s[0], s[1]), (s[2], s[3])], fill=col, width=3)
    for row in L.get("floor_rows", []):
        for p in row["points"]:
            dr.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], outline=(255, 255, 0, 255), width=2)
    for hgt in L.get("heights", []):
        b = cam.on_plane(hgt["bottom"])
        dr.line([tuple(hgt["bottom"]), tuple(hgt["top"])], fill=(255, 255, 0, 255), width=2)
        if b is not None:
            t = cam.project(b + np.array([0, 0, hgt["height"]]))
            dr.ellipse([t[0] - 6, t[1] - 6, t[0] + 6, t[1] + 6], outline=(255, 0, 0, 255), width=2)
    for pt in L.get("points", []):
        q = cam.project(pt["xyz"])
        dr.ellipse([q[0] - 5, q[1] - 5, q[0] + 5, q[1] + 5], outline=(255, 0, 0, 255), width=2)
        dr.ellipse([pt["uv"][0] - 3, pt["uv"][1] - 3, pt["uv"][0] + 3, pt["uv"][1] + 3], fill=(0, 255, 0, 255))
    im.save(out)
    return out


def run(project_dir, ref_id=None):
    P = Project(project_dir)
    LM = read_json(P.path("scene", "landmarks.json"))
    if LM is None:
        raise SystemExit("03_project/landmarks.json is missing (run `r2s lines` and annotate first)")
    R = Report("camera", P.path("reports", "camera.json"))
    out = read_json(P.path("scene", "camera.json"), {}) or {}
    refs = [ref_id] if ref_id else list(LM.keys())
    for rid in [r for r in refs if not r.startswith("_")]:
        L = dict(LM[rid])
        ref = P.reference_path(rid)
        W, H = Image.open(ref).size
        det = read_json(P.path("scene", f"lines_{rid}.json"), {}).get("segments", [])
        L["lines"] = _resolve_lines(L.get("lines", {}), det)
        n_y = len(L["lines"].get("y", []))
        R.check(f"{rid}: at least two depth (y) lines", n_y >= 2, n_y)
        R.check(f"{rid}: a scale anchor (known height, spacing or points)",
                bool(L.get("heights") or L.get("floor_rows") or L.get("points")))
        R.check(f"{rid}: a focal-length cue (circles, floor rows, x lines or points)",
                bool(L.get("circles") or L.get("floor_rows") or L.get("points") or L["lines"].get("x")))
        cam, model, names = fit(L, W, H)
        res, info = residuals(cam, L, detail=True)
        groups = {}
        for g, name, e in info:
            groups.setdefault(g, []).append(e)
        stats = {g: {"rms": round(float(np.sqrt(np.mean(np.square(v)))), 2), "max": round(float(np.max(v)), 2),
                     "n": len(v)} for g, v in groups.items()}
        allv = [e for _, _, e in info]
        rms, mx = float(np.sqrt(np.mean(np.square(allv)))), float(np.max(allv))
        R.graded(f"{rid}: landmark RMS residual (px)", rms, GATES["rms_warn"], GATES["rms_fail"], f"{rms:.2f}")
        R.graded(f"{rid}: worst landmark residual (px)", mx, GATES["max_warn"], GATES["max_fail"],
                 f"{mx:.2f} at {max(info, key=lambda t: t[2])[:2]}")
        R.check(f"{rid}: camera height plausible for a hand-held/tripod photo (0.5-3 m)", 0.5 <= cam.h <= 3.0,
                round(cam.h, 3), warn_only=True)
        bl = blender_params(cam, W, H, model)
        f_rel = cam.std.get("f", 0) / cam.f
        R.graded(f"{rid}: focal length determined (relative std)", f_rel, 0.03, 0.10, f"f = {cam.f:.0f} +- {cam.std.get('f', 0):.0f} px")
        R.check(f"{rid}: focal length plausible (12-200 mm full-frame)", 12 <= bl["lens"] <= 200, bl["lens"], warn_only=True)
        ov = overlay(ref, cam, L, info, P.path("renders", "compare", f"camera_overlay_{rid}.png"))
        out[rid] = {"model": model, "fitted": names,
                    "f_px": round(cam.f, 2), "cx": round(cam.cx, 2), "cy": round(cam.cy, 2), "h": round(cam.h, 4),
                    "yaw_deg": round(math.degrees(cam.yaw), 3), "pitch_deg": round(math.degrees(cam.pitch), 3),
                    "roll_deg": round(math.degrees(cam.roll), 3),
                    "std": {k: round(v, 4) for k, v in cam.std.items()}, "note": getattr(cam, "note", ""),
                    "blender": bl, "residuals_px": stats,
                    "rms_px": round(rms, 2), "max_px": round(mx, 2),
                    "worst": sorted([[g, n, round(e, 2)] for g, n, e in info], key=lambda t: -t[2])[:5],
                    "assumptions": [f"{h['name']}: {h['height']} m ({h.get('basis', 'assumed')})" for h in L.get("heights", [])]
                    + [f"{r.get('name', 'row')}: spacing {r['spacing']} m ({r.get('basis', 'assumed')})" for r in L.get("floor_rows", [])],
                    "overlay": P.rel(ov)}
        if getattr(cam, "note", ""):
            print(f"R2S | {rid}: {cam.note}")
        print(f"R2S | {rid}: {model} f={cam.f:.1f}+-{cam.std.get('f', 0):.1f}px lens={bl['lens']}mm h={cam.h:.3f}+-{cam.std.get('h', 0):.3f}m "
              f"shift=({bl['shift_x']}, {bl['shift_y']}) rms={rms:.2f}px max={mx:.2f}px")
    write_json(P.path("scene", "camera.json"), out)
    R.put("camera", out)
    R.write()
    return R


# ------------------------------------------------------------------ helper: line detection
def detect_lines(project_dir, ref_id=None, min_frac=0.03):
    """Detect straight segments, group them by vanishing direction, draw them numbered."""
    import cv2
    P = Project(project_dir)
    rid = ref_id or P.references()[0]["id"]
    ref = P.reference_path(rid)
    g = cv2.cvtColor(cv2.imread(ref), cv2.COLOR_BGR2GRAY)
    H, W = g.shape
    minlen = min_frac * math.hypot(W, H)
    segs = []
    try:
        lsd = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
        found = lsd.detect(g)[0]
        segs = [] if found is None else np.asarray(found, float).reshape(-1, 4).tolist()
    except Exception:
        e = cv2.Canny(g, 60, 160)
        found = cv2.HoughLinesP(e, 1, np.pi / 720, 60, minLineLength=int(minlen), maxLineGap=4)
        segs = [] if found is None else np.asarray(found, float).reshape(-1, 4).tolist()
    segs = [s for s in segs if math.hypot(s[2] - s[0], s[3] - s[1]) >= minlen]
    segs.sort(key=lambda s: -math.hypot(s[2] - s[0], s[3] - s[1]))
    segs = segs[:250]

    def ang(s):
        a = math.degrees(math.atan2(s[3] - s[1], s[2] - s[0])) % 180
        return a
    groups = {"z": [], "x": [], "other": []}
    for i, s in enumerate(segs):
        a = ang(s)
        if abs(a - 90) < 1.5:
            groups["z"].append(i)
        elif a < 1.5 or a > 178.5:
            groups["x"].append(i)
        else:
            groups["other"].append(i)
    # RANSAC: the dominant vanishing point among the remaining segments = the depth (y) family
    rng = np.random.default_rng(0)
    oth = groups["other"]
    best, best_in = None, []
    for _ in range(min(2000, len(oth) ** 2)):
        if len(oth) < 2:
            break
        a, b = rng.choice(oth, 2, replace=False)
        vp = _vp_from_segments([segs[a], segs[b]])
        if vp is None:
            continue
        inl = []
        for i in oth:
            s = segs[i]
            m = np.array([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2])
            d1 = np.array([s[2] - s[0], s[3] - s[1]]); d2 = vp - m
            c = abs(d1 @ d2) / (np.linalg.norm(d1) * np.linalg.norm(d2) + 1e-9)
            if c > math.cos(math.radians(1.0)):
                inl.append(i)
        if len(inl) > len(best_in):
            best, best_in = vp, inl
    groups["y"] = best_in
    groups["other"] = [i for i in oth if i not in best_in]
    rec = {"reference": P.rel(ref), "segments": [[round(x, 1) for x in s] for s in segs],
           "suggested": {k: v for k, v in groups.items()},
           "vp_y": None if best is None else [round(float(best[0]), 1), round(float(best[1]), 1)],
           "note": "Suggestions only: check each id on the drawing before citing it in landmarks.json."}
    write_json(P.path("scene", f"lines_{rid}.json"), rec)
    im = Image.open(ref).convert("RGB")
    dr = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype("arial.ttf", 13)
    except OSError:
        font = ImageFont.load_default()
    cols = {"x": (255, 60, 60), "y": (60, 230, 60), "z": (60, 140, 255), "other": (200, 200, 200)}
    for k, ids in groups.items():
        for i in ids:
            s = segs[i]
            dr.line([(s[0], s[1]), (s[2], s[3])], fill=cols[k], width=2)
            dr.text(((s[0] + s[2]) / 2 + 3, (s[1] + s[3]) / 2 - 7), f"#{i}", fill=cols[k], font=font)
    out = P.path("renders", "compare", f"lines_{rid}.png")
    im.save(out)
    print(f"R2S | {len(segs)} segments: x {len(groups['x'])}, y {len(groups['y'])}, z {len(groups['z'])}, "
          f"other {len(groups['other'])}; vp_y {rec['vp_y']} -> {P.rel(out)}")
    return rec
