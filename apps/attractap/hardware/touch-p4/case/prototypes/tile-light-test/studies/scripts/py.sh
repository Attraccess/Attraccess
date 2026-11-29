#!/usr/bin/env bash
unset LD_LIBRARY_PATH
exec nix shell --impure --expr 'let p = import <nixpkgs> {}; in p.python3.withPackages (ps: [ps.trimesh ps.manifold3d ps.numpy ps.lxml ps.networkx ps.shapely ps.matplotlib ps.scipy ps.rtree])' -c python3 -I "$@"
