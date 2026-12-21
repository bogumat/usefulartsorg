"""Triangulate Bambu Lab's P1P Modplate STEP reference for bambu-p1p.mjs.
Usage: python3 p1p-step.py p1pframe.stp p1p-parts.json (cadquery-ocp-novtk).
"""
import json
import sys

from OCP.BRep import BRep_Tool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Iterator


def children(part):
    it = TopoDS_Iterator(part)
    while it.More():
        yield it.Value()
        it.Next()


def triangulate(part):
    # Keep face seams for sharp folds, share vertices around each fillet.
    BRepMesh_IncrementalMesh(part, 0.09, False, 0.32, True)
    faces = TopExp_Explorer(part, TopAbs_FACE)
    positions, indices = [], []
    while faces.More():
        face = TopoDS.Face(faces.Current())
        location = TopLoc_Location()
        mesh = BRep_Tool.Triangulation_s(face, location)
        if mesh is None:  # degenerate trimmed faces
            faces.Next()
            continue
        transform = location.Transformation()
        start = len(positions) // 3 - 1
        for i in range(1, mesh.NbNodes() + 1):
            x, y, z = mesh.Node(i).Transformed(transform).Coord()
            positions.extend((round(x, 4), round(z, 4), round(-y, 4)))
        for i in range(1, mesh.NbTriangles() + 1):
            a, b, c = mesh.Triangle(i).Get()
            if face.Orientation() == TopAbs_REVERSED:
                b, c = c, b
            indices.extend((a + start, b + start, c + start))
        faces.Next()
    return dict(positions=positions, indices=indices)


reader = STEPControl_Reader()
reader.ReadFile(sys.argv[1])
reader.TransferRoots()
printer, _, ams = children(reader.OneShape())  # omit duplicate panelled printer
frame = list(children(printer))
display = frame.pop(10)
assert len(frame) == 11
with open(sys.argv[2], "w") as output:
    json.dump({name: [triangulate(part) for part in parts] for name, parts in
               [('frame', frame), ('display', children(display)), ('ams', children(ams))]},
              output, separators=(',', ':'))
