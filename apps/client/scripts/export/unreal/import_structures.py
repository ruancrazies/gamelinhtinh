"""Run inside the UE5 editor (Tools > Execute Python Script) after importing the landscape.

Imports every structure GLB and puts it where world.json says. Needs the "Python Editor Script Plugin" and
"Editor Scripting Utilities". Positions and yaws in world.json are already UE centimetres and degrees.
"""
import json
import os

import unreal

ROOT = os.path.dirname(os.path.abspath(__file__))
DEST = "/Game/HubCity/Structures"

with open(os.path.join(ROOT, "world.json"), encoding="utf-8") as f:
    world = json.load(f)

tasks = []
for s in world["structures"]:
    task = unreal.AssetImportTask()
    task.filename = os.path.join(ROOT, s["model"])
    task.destination_path = "%s/%s" % (DEST, s["id"])
    task.automated = True
    task.replace_existing = True
    task.save = True
    tasks.append(task)
unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)

actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
with unreal.ScopedEditorTransaction("Hub City structures"):
    for s in world["structures"]:
        where = unreal.Vector(*s["position"])
        turn = unreal.Rotator(roll=0.0, pitch=0.0, yaw=s["yaw"])
        for path in unreal.EditorAssetLibrary.list_assets("%s/%s" % (DEST, s["id"]), recursive=True):
            mesh = unreal.EditorAssetLibrary.load_asset(path)
            if isinstance(mesh, unreal.StaticMesh):
                actor = actors.spawn_actor_from_object(mesh, where, turn)
                actor.set_actor_label(s["id"])
unreal.log("Hub City: %d structures placed" % len(world["structures"]))
