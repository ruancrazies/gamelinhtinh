// Editor script: put it in Assets/Editor, then menu "Hub City > Import world" and pick the exported folder.
// Needs a glTF importer (package com.unity.cloud.gltfast) for the models. The terrain works without it.
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;

public static class HubCityImporter
{
    [Serializable] class TerrainInfo { public int tiles; public int tileResolution; public float tileSize; public float terrainHeight; public float seaLevel; public float[] origin; }
    [Serializable] class Region { public int index; public string layer; public string mapColor; }
    [Serializable] class Placed { public string id; public string model; public float[] position; public float yaw; }
    [Serializable] class World { public TerrainInfo terrain; public Region[] regions; public Placed[] structures; }

    const string Root = "Assets/HubCity";

    [MenuItem("Hub City/Import world")]
    static void Import()
    {
        var dir = EditorUtility.OpenFolderPanel("Exported folder (contains world.json)", "", "");
        if (string.IsNullOrEmpty(dir)) return;
        var world = JsonUtility.FromJson<World>(File.ReadAllText(Path.Combine(dir, "world.json")));
        Directory.CreateDirectory(Root + "/Terrain");
        Directory.CreateDirectory(Root + "/Models");
        AssetDatabase.Refresh();
        try
        {
            var layers = Layers(world);
            var parent = new GameObject("HubCity Terrain").transform;
            var t = world.terrain;
            for (int z = 0; z < t.tiles; z++)
                for (int x = 0; x < t.tiles; x++)
                {
                    EditorUtility.DisplayProgressBar("Hub City", $"Terrain {x}, {z}", (z * t.tiles + x) / (float)(t.tiles * t.tiles));
                    Tile(dir, t, x, z, layers, parent);
                }
            Structures(dir, world);
            var sea = GameObject.CreatePrimitive(PrimitiveType.Plane);
            sea.name = "Sea";
            sea.transform.localScale = Vector3.one * (t.tiles * t.tileSize / 10f);
            sea.transform.position = new Vector3(t.origin[0] + t.tiles * t.tileSize / 2f, t.seaLevel, t.origin[2] + t.tiles * t.tileSize / 2f);
        }
        finally { EditorUtility.ClearProgressBar(); }
        AssetDatabase.SaveAssets();
    }

    /// One flat-coloured layer per region: give each its real textures afterwards (see groundMaterials in world.json).
    static TerrainLayer[] Layers(World world)
    {
        var list = new TerrainLayer[world.regions.Length];
        foreach (var r in world.regions)
        {
            ColorUtility.TryParseHtmlString(r.mapColor, out var c);
            var tex = new Texture2D(4, 4);
            var px = new Color[16];
            for (int i = 0; i < 16; i++) px[i] = c;
            tex.SetPixels(px);
            tex.Apply();
            AssetDatabase.CreateAsset(tex, $"{Root}/Terrain/{r.layer}_color.asset");
            var layer = new TerrainLayer { diffuseTexture = tex, tileSize = new Vector2(8, 8) };
            AssetDatabase.CreateAsset(layer, $"{Root}/Terrain/{r.layer}.terrainlayer");
            list[r.index] = layer;
        }
        return list;
    }

    static void Tile(string dir, TerrainInfo t, int x, int z, TerrainLayer[] layers, Transform parent)
    {
        int n = t.tileResolution;
        var raw = File.ReadAllBytes($"{dir}/tiles/height_{x}_{z}.raw");
        var heights = new float[n, n];
        for (int r = 0, o = 0; r < n; r++)
            for (int c = 0; c < n; c++, o += 2) heights[r, c] = (raw[o] | raw[o + 1] << 8) / 65535f;

        int a = n - 1;
        var ids = File.ReadAllBytes($"{dir}/tiles/regions_{x}_{z}.raw");
        var slot = new Dictionary<int, int>();
        for (int o = 0; o < ids.Length; o += 6)
            for (int k = 0; k < 3; k++)
                if (ids[o + 3 + k] > 0 && !slot.ContainsKey(ids[o + k])) slot[ids[o + k]] = slot.Count;
        var used = new TerrainLayer[slot.Count];
        foreach (var e in slot) used[e.Value] = layers[e.Key];
        var alpha = new float[a, a, slot.Count];
        for (int r = 0, o = 0; r < a; r++)
            for (int c = 0; c < a; c++, o += 6)
                for (int k = 0; k < 3; k++)
                    if (ids[o + 3 + k] > 0) alpha[r, c, slot[ids[o + k]]] += ids[o + 3 + k] / 255f;

        var data = new TerrainData { heightmapResolution = n, alphamapResolution = a };
        data.size = new Vector3(t.tileSize, t.terrainHeight, t.tileSize);
        data.SetHeights(0, 0, heights);
        AssetDatabase.CreateAsset(data, $"{Root}/Terrain/tile_{x}_{z}.asset");
        data.terrainLayers = used;
        data.SetAlphamaps(0, 0, alpha);
        var go = Terrain.CreateTerrainGameObject(data);
        go.name = $"tile_{x}_{z}";
        go.transform.SetParent(parent);
        go.transform.position = new Vector3(t.origin[0] + x * t.tileSize, t.origin[1], t.origin[2] + z * t.tileSize);
        go.GetComponent<Terrain>().allowAutoConnect = true;
    }

    static void Structures(string dir, World world)
    {
        foreach (var s in world.structures) File.Copy($"{dir}/{s.model}", $"{Root}/Models/{s.id}.glb", true);
        AssetDatabase.Refresh();
        var parent = new GameObject("HubCity Structures").transform;
        foreach (var s in world.structures)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{Root}/Models/{s.id}.glb");
            if (prefab == null) { Debug.LogWarning($"{s.id}: no glTF importer installed, model skipped"); continue; }
            var go = (GameObject)PrefabUtility.InstantiatePrefab(prefab, parent);
            // glTFast mirrors X where this export mirrors Z: half a turn apart
            go.transform.SetPositionAndRotation(new Vector3(s.position[0], s.position[1], s.position[2]), Quaternion.Euler(0, s.yaw + 180f, 0));
        }
    }
}
