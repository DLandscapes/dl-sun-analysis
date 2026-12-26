"""DL Sun Analysis - the reference of the wind method: moving air through a box of cells (numpy).

A lattice Boltzmann method with 19 directions and a regularised collision (Latt and Chopard 2006) whose trace is dropped,
turbulence by Prandtl's mixing length, rough walls by the logarithmic law. Lattice units: cell = 1, step = 1.
Arrays are [up, across, along]. js/flow.js does the same on the graphics card; vectors - 004.json compares them.
"""
import numpy as np

SOLID, FAR, OUT = -1, -2, -3
C = [(0, 0, 0)]                                     # along, up, across; each followed by its opposite
for c in [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0), (1, -1, 0), (1, 0, 1), (1, 0, -1), (0, 1, 1), (0, 1, -1)]:
    C += [c, tuple(-v for v in c)]
C = np.array(C)
W = np.array([1 / 3, 1 / 18, 1 / 36])[(C ** 2).sum(1)]
OPP = np.array([0] + [i + 1 if i % 2 else i - 1 for i in range(1, 19)])


def equilibrium(r, u):
    """Less the weights: r = density - 1, u = [3, ...]."""
    cu = np.tensordot(C, u, 1)
    return W[:, None, None, None] * (r + (1 + r) * (3 * cu + 4.5 * cu ** 2 - 1.5 * (u ** 2).sum(0)))


def moments(f):
    r = f.sum(0)
    return r, np.tensordot(C.T, f, 1) / (1 + r)


def blow(medium, steps):
    """medium: [up, across, along, 4] as in js/flow.js. Returns the velocity [3 (along, up, across), up, across, along]."""
    kind, wall, drag, start = np.moveaxis(np.asarray(medium, float), -1, 0)
    air, solid = kind >= 0, kind == SOLID
    rest = equilibrium(np.zeros(kind.shape), np.stack([start, 0 * start, 0 * start]))
    f = rest.copy()
    hit = np.stack([np.roll(solid, (c[1], c[2], c[0]), (0, 1, 2)) for c in C])   # the cell a direction comes from is solid
    near = wall > 0
    slide = np.where(near, 1 - 1 / np.maximum(wall, 1), 0)
    free = np.stack([~(hit[a] | hit[a + 1]) for a in (1, 3, 5)])
    for _ in range(steps):
        g = np.stack([np.where(hit[i], f[OPP[i]], np.roll(f[i], (c[1], c[2], c[0]), (0, 1, 2))) for i, c in enumerate(C)])
        push = 6 * W[:, None, None, None] * np.tensordot(C, slide * free * moments(f)[1], 1) * (hit & near)
        g += push
        g[0] -= push.sum(0)
        r, u = moments(g)
        rest_ = g - equilibrium(r, u)
        stress = np.einsum("i...,ia,ib->ab...", rest_, C, C)
        stress -= np.trace(stress)[None, None] / 3 * np.eye(3)[:, :, None, None, None]
        shear, speed = 1.5 * np.sqrt(2 * (stress ** 2).sum((0, 1))), np.sqrt((u ** 2).sum(0))
        tau = 0.5 * (0.5 + np.sqrt(0.25 + 12 * np.maximum(kind, 0) * shear))
        tau = np.where(near, np.maximum(tau, 0.5 + 0.24 * speed / np.maximum(wall, 1)), tau)
        u = u / (1 + drag * speed)
        new = equilibrium(r, u) + (1 - 1 / np.maximum(tau, 0.5005)) * 4.5 * W[:, None, None, None] * np.einsum("ab...,ia,ib->i...", stress, C, C)
        before = np.roll(f, 1, 3)                    # the outlet: as the cell before it, at the pressure outside
        rb, ub = moments(before)
        leave = before + equilibrium(0 * rb, ub) - equilibrium(rb, ub)
        f = np.where(air, new, np.where(kind == OUT, leave, np.where(kind == FAR, rest, 0)))
    return np.where(solid, 0, moments(f)[1])
