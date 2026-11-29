"""Dedicated headless main-thread pump for the upstream Blender MCP handlers.
No scene generation is defined here; GPT-6 Astra authors geometry via MCP.
"""
import bpy,sys,pathlib,importlib.util,socket,threading,time,tempfile,os
root=pathlib.Path(__file__).resolve().parents[1]
reference_deps=pathlib.Path(os.environ.get('ARKBOT_REFERENCE_DEPS_DIR',str(root/'runtime/reference-deps')))
if reference_deps.is_dir():sys.path.insert(0,str(reference_deps))
args=sys.argv[sys.argv.index('--')+1:];job=pathlib.Path(args[0]).resolve();port=int(args[1]) if len(args)>1 else 9883
if not job.is_relative_to(root/'runtime/jobs') or not job.is_dir():raise ValueError('Private job directory required.')
tmp=job/'_blender_tmp';tmp.mkdir(exist_ok=True);tempfile.tempdir=str(tmp);bpy.context.preferences.filepaths.temporary_directory=str(tmp)
spec=importlib.util.spec_from_file_location('roomstage_astra_blendermcp',pathlib.Path(os.environ.get('BLENDER_MCP_ADDON',str(root.parent/'.local-tools/blender-addon.py'))))
addon=importlib.util.module_from_spec(spec);sys.modules[spec.name]=addon;spec.loader.exec_module(addon)
for feature in ('polyhaven','hyper3d','sketchfab','polypizza','hunyuan3d'):setattr(bpy.types.Scene,'blendermcp_use_'+feature,bpy.props.BoolProperty(default=False))
bridge=addon.BlenderMCPServer(host='127.0.0.1',port=port)
# Upstream's GUI start relies on app timers. In background mode, this loop
# executes its same command queue on Blender's main thread instead.
bridge.running=True;bridge.socket=socket.socket(socket.AF_INET,socket.SOCK_STREAM);bridge.socket.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);bridge.socket.bind((bridge.host,bridge.port));bridge.socket.listen(5)
bridge.server_thread=threading.Thread(target=bridge._server_loop,daemon=True);bridge.server_thread.start()
print('ASTRA_BLENDER_MCP_READY',port,flush=True)
try:
 while bridge.running:bridge._drain_command_queue();time.sleep(.025)
finally:
 bridge.stop()
