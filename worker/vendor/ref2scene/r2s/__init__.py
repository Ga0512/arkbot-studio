"""ref2scene: reference photo(s) -> GPT Image views -> Tripo models -> camera-matched Blender scene.

System-Python modules (project, prompts, views, tripo, models, camera, compare, status) run in a
normal shell; r2s/blender/ runs inside Blender (`--background`). See README.md and docs/WORKFLOW.md.
"""
from .project import VERSION  # noqa: F401
