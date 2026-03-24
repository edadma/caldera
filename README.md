# Caldera

A native macOS GUI for [Colima](https://github.com/abiosoft/colima) — manage your VMs, containers, and images without leaving a dashboard. Built with Electron, React, and TypeScript.

## Install (macOS)

```bash
brew install --cask edadma/tap/caldera
```

To update to the latest version:

```bash
brew update && brew upgrade --cask caldera
```

> **Note:** Caldera is not yet code-signed. On first launch, right-click the app and select "Open" to bypass Gatekeeper.

### Prerequisites

- [Colima](https://github.com/abiosoft/colima) — `brew install colima`
- [Docker CLI](https://docs.docker.com/engine/install/) — `brew install docker`

## Features

### Colima VM Management
- View all Colima profiles with status, architecture, CPU, memory, disk, and runtime
- Start and stop VMs with loading spinners during transitions
- Status indicators — green for running, red for stopped

### Container Management
- List all containers with name, image, status, ports, CPU, and memory usage
- Start, stop, and remove containers with confirmation modals for destructive actions
- Expandable rows — click a container to see mounted volumes, port mappings, environment variables, and live logs
- Live logs auto-refresh every 2 seconds with scrollable output

### Image Management
- List all images with repository, tag, size, container count, and creation date
- Pull images by name with indeterminate progress bar and cancel support
- Remove images with confirmation modal

### Dashboard
- Adaptive polling — 250ms during transitions, 1s while containers are in the seconds range, 5s once settled
- Docker stats (CPU/memory) polled separately every 3 seconds
- Automatic Docker readiness detection after VM startup with loading spinners on tables
- Dark/light theme toggle

## Development

```bash
git clone git@github.com:edadma/caldera.git
cd caldera
npm install
npm run dev:electron
```

### Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server only (renderer at localhost:5173) |
| `npm run dev:electron` | Full Electron dev mode (Vite + Electron) |
| `npm run build` | Production build |
| `npm run electron` | Build and launch Electron |

## License

MIT
