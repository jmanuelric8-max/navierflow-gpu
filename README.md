# NavierFlow GPU — WebGL2 Navier-Stokes Fluid Dynamics Solver

**NavierFlow GPU** is a zero-dependency, GPU-accelerated 2D fluid dynamics simulator written in raw **WebGL2** and **GLSL ES 3.00** fragment shaders. It solves the incompressible Navier-Stokes equations in real time using ping-pong floating-point framebuffers (`RGBA16F`), complete with interactive solid obstacles, a live Wind Tunnel mode, and 3D specular liquid shading.

**Live Demo:** [https://jmanuelric8-max.github.io/navierflow-gpu/](https://jmanuelric8-max.github.io/navierflow-gpu/)

## GPU Solver Pipeline (`js/shaders.js`)

1. **Splat Injection:** Gaussian impulse injection into velocity and dye fields.
2. **Curl & Vorticity Confinement:** Computes $\nabla \times \vec{u}$ and injects rotational force to sustain realistic turbulent eddies.
3. **Divergence & Neumann Boundaries:** Computes $\nabla \cdot \vec{u}$ with solid-wall reflection against user-drawn obstacles.
4. **Jacobi Pressure Projection:** Solves $\nabla^2 p = \nabla \cdot \vec{u}$ across 22 iterative GPU passes.
5. **Helmholtz-Hodge Gradient Subtraction:** Enforces $\nabla \cdot \vec{u}_{new} = 0$ for incompressible flow around obstacles.
6. **Semi-Lagrangian Advection & 3D Specular Shading:** Advects velocity/dye and computes screen-space luminance normals for liquid specular lighting.

## Features

- **Real-Time Solid Obstacles:** Paint walls directly into the fluid domain to deflect flow or erase boundaries.
- **Wind Tunnel Mode:** Spawns an aerodynamic cylinder and injects continuous flow to generate live von Kármán vortex streets.
- **3D Specular Shading Toggle & Color Palettes:** Switch between Cyber Neon, Solar Plasma, and Bioluminescent palettes.
- **Pause (`Space`) & High-Res PNG Export:** Freeze any vortex formation and download a direct WebGL2 framebuffer snapshot.

## Project Structure

```text
navierflow-gpu/
├── index.html
├── README.md
├── css/
│   └── styles.css
└── js/
    ├── shaders.js
    └── app.js