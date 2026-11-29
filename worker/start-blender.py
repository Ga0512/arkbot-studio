import importlib.util
import pathlib
import sys
import bpy
tools = pathlib.Path(__file__).resolve().parents[2] / '.local-tools'
spec = importlib.util.spec_from_file_location('roomstage_blendermcp', tools / 'blender-addon.py')
addon = importlib.util.module_from_spec(spec)
sys.modules['roomstage_blendermcp'] = addon
spec.loader.exec_module(addon)
for feature in ('polyhaven','hyper3d','sketchfab','polypizza','hunyuan3d'):
    setattr(bpy.types.Scene, 'blendermcp_use_' + feature, bpy.props.BoolProperty(default=False))
bridge = addon.BlenderMCPServer(host='127.0.0.1', port=9881)
bridge.start()
bpy.types.roomstage_mcp = bridge
print('ROOMSTAGE_BLENDER_READY', flush=True)
