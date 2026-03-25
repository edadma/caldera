import { useEffect, useState, useCallback, useRef } from 'react'
import { Flex, Typography, Button, Table, Tag, Space, Modal, ThemeController, Input, Progress } from 'asterui'
import type { ColumnType, ExpandableConfig } from 'asterui'

const { Title } = Typography

declare global {
  interface Window {
    caldera: {
      colimaList: () => Promise<any[]>
      colimaStart: (profile?: string) => Promise<string>
      colimaStop: (profile?: string) => Promise<string>
      colimaDelete: (profile: string) => Promise<string>
      colimaStatus: (profile?: string) => Promise<any>
      dockerPs: () => Promise<any[] | null>
      dockerStats: () => Promise<Record<string, { cpu: string; mem: string }> | null>
      dockerInspect: (id: string) => Promise<any>
      dockerPull: (image: string) => Promise<string>
      dockerPullCancel: () => Promise<void>
      dockerImages: () => Promise<any[] | null>
      dockerStart: (id: string) => Promise<string>
      dockerStop: (id: string) => Promise<string>
      dockerRm: (id: string) => Promise<string>
      dockerRmi: (id: string) => Promise<string>
      dockerLogs: (id: string, tail?: number) => Promise<string>
    }
  }
}

function showError(title: string, err?: unknown) {
  const content = err instanceof Error ? err.message : String(err || '')
  Modal.error({ title, content })
}

const SLOW_POLL_INTERVAL = 5000
const POLL_INTERVAL = 1000
const FAST_POLL_INTERVAL = 250

function ContainerDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<any>(null)
  const [logs, setLogs] = useState<string>('')
  const logsEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    window.caldera.dockerInspect(id).then(setDetail).catch((e) => showError('Failed to inspect container', e))
  }, [id])

  useEffect(() => {
    const fetchLogs = () => {
      window.caldera.dockerLogs(id, 200).then(setLogs).catch(() => {})
    }
    fetchLogs()
    const timer = setInterval(fetchLogs, 2000)
    return () => clearInterval(timer)
  }, [id])

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs])

  if (!detail) return <Typography.Text type="secondary">Loading…</Typography.Text>

  const mounts: any[] = detail.Mounts || []
  const env: string[] = detail.Config?.Env || []
  const ports = detail.NetworkSettings?.Ports || {}
  const portEntries = Object.entries(ports).flatMap(([container, bindings]: [string, any]) =>
    (bindings || []).map((b: any) => ({ host: `${b.HostIp || '0.0.0.0'}:${b.HostPort}`, container }))
  )

  return (
    <Flex direction="column" gap="sm" className="p-2">
      {mounts.length > 0 && (
        <Flex direction="column" gap="xs">
          <Typography.Text strong>Volumes</Typography.Text>
          {mounts.map((m: any, i: number) => (
            <Typography.Text key={i} type="secondary" className="font-mono text-xs">
              {m.Source} → {m.Destination} ({m.Type}{m.RW ? '' : ', read-only'})
            </Typography.Text>
          ))}
        </Flex>
      )}
      {portEntries.length > 0 && (
        <Flex direction="column" gap="xs">
          <Typography.Text strong>Ports</Typography.Text>
          {portEntries.map((p, i) => (
            <Typography.Text key={i} type="secondary" className="font-mono text-xs">
              {p.host} → {p.container}
            </Typography.Text>
          ))}
        </Flex>
      )}
      {env.length > 0 && (
        <Flex direction="column" gap="xs">
          <Typography.Text strong>Environment</Typography.Text>
          {env.map((e: string, i: number) => (
            <Typography.Text key={i} type="secondary" className="font-mono text-xs">{e}</Typography.Text>
          ))}
        </Flex>
      )}
      <Flex direction="column" gap="xs">
        <Typography.Text strong>Logs</Typography.Text>
        <pre className="font-mono text-xs opacity-70 bg-base-200 rounded p-2 max-h-48 overflow-auto whitespace-pre-wrap">
          {logs || 'No logs'}
          <div ref={logsEndRef} />
        </pre>
      </Flex>
    </Flex>
  )
}

function StatusTag({ status }: { status: string }) {
  const s = status.toLowerCase()
  const color = s.includes('running') || s.includes('up')
    ? 'success'
    : s.includes('exited') || s.includes('stopped')
      ? 'error'
      : 'warning'
  return <Tag color={color} size="sm" className="whitespace-nowrap">{status}</Tag>
}

export default function App() {
  const [vms, setVms] = useState<any[]>([])
  const [containers, setContainers] = useState<any[]>([])
  const [images, setImages] = useState<any[]>([])
  const [vmPending, setVmPending] = useState<Record<string, 'starting' | 'stopping'>>({})
  const [containerPending, setContainerPending] = useState<Record<string, 'starting' | 'stopping'>>({})
  const [stats, setStats] = useState<Record<string, { cpu: string; mem: string }>>({})
  const [pullImage, setPullImage] = useState('')
  const [pulling, setPulling] = useState(false)
  const pullCancelledRef = useRef(false)
  const [dockerReady, setDockerReady] = useState(false)
  const timerRef = useRef<ReturnType<typeof setInterval>>(null)
  const statsTimerRef = useRef<ReturnType<typeof setInterval>>(null)

  const refresh = useCallback(async () => {
    const v = await window.caldera.colimaList()
    setVms(v)

    const hasRunning = v.some((vm: any) => String(vm.status).toLowerCase().includes('running'))
    if (hasRunning) {
      const [c, i] = await Promise.all([
        window.caldera.dockerPs(),
        window.caldera.dockerImages(),
      ])
      if (c !== null && i !== null) {
        setContainers(c)
        setImages(i)
        setDockerReady(true)
        // Clear container pending states when state has changed
        setContainerPending((prev) => {
          const next = { ...prev }
          for (const ct of c) {
            const running = String(ct.State).toLowerCase() === 'running'
            if (next[ct.ID] === 'starting' && running) delete next[ct.ID]
            if (next[ct.ID] === 'stopping' && !running) delete next[ct.ID]
          }
          return next
        })
      }
      // null means docker not ready yet — keep previous data, stay fast polling
    } else {
      setContainers([])
      setImages([])
      setDockerReady(false)
    }

    // Clear pending state for VMs that have finished transitioning
    setVmPending((prev) => {
      const next = { ...prev }
      for (const vm of v) {
        const name = vm.name || vm.profile || 'default'
        const running = String(vm.status).toLowerCase().includes('running')
        if (next[name] === 'starting' && running) delete next[name]
        if (next[name] === 'stopping' && !running) delete next[name]
      }
      for (const name of Object.keys(next)) {
        if (next[name] === 'stopping' && !v.some((vm: any) => (vm.name || vm.profile || 'default') === name)) {
          delete next[name]
        }
      }
      return next
    })
  }, [])

  // Fast poll while VMs are transitioning OR docker isn't ready yet after a VM start
  const hasVmRunning = vms.some((vm: any) => String(vm.status).toLowerCase().includes('running'))
  const hasPending = Object.keys(vmPending).length > 0
  const hasContainerPending = Object.keys(containerPending).length > 0
  const dockerLoading = hasVmRunning && !dockerReady
  const needsFastPoll = hasPending || hasContainerPending || dockerLoading
  const hasSeconds = containers.some((c: any) => String(c.Status).toLowerCase().includes('second'))
  const interval = needsFastPoll ? FAST_POLL_INTERVAL : hasSeconds ? POLL_INTERVAL : SLOW_POLL_INTERVAL

  useEffect(() => {
    refresh()
    timerRef.current = setInterval(refresh, interval)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [refresh, interval])

  // Stats polling — separate and slower since docker stats takes ~1s to sample
  const refreshStats = useCallback(async () => {
    if (!dockerReady) return
    const s = await window.caldera.dockerStats()
    if (s) setStats(s)
  }, [dockerReady])

  useEffect(() => {
    refreshStats()
    statsTimerRef.current = setInterval(refreshStats, 3000)
    return () => { if (statsTimerRef.current) clearInterval(statsTimerRef.current) }
  }, [refreshStats])

  const doPull = () => {
    if (!pullImage.trim() || pulling) return
    setPulling(true)
    pullCancelledRef.current = false
    window.caldera.dockerPull(pullImage.trim())
      .then(() => { setPullImage(''); refresh() })
      .catch((e) => {
        if (!pullCancelledRef.current) {
          showError(`Failed to pull "${pullImage}"`, e)
        }
      })
      .finally(() => setPulling(false))
  }

  const vmColumns: ColumnType<any>[] = [
    { key: 'name', title: 'Name', dataIndex: 'name' },
    {
      key: 'status', title: 'Status', dataIndex: 'status',
      render: (value) => <StatusTag status={String(value)} />,
    },
    { key: 'arch', title: 'Arch', dataIndex: 'arch' },
    { key: 'cpus', title: 'CPUs', dataIndex: 'cpus' },
    { key: 'memory', title: 'Memory', dataIndex: 'memory' },
    { key: 'disk', title: 'Disk', dataIndex: 'disk' },
    { key: 'runtime', title: 'Runtime', dataIndex: 'runtime' },
    {
      key: 'actions', title: '', render: (_value, record) => {
        const name = record.name || record.profile || 'default'
        const running = String(record.status).toLowerCase().includes('running')
        const pending = vmPending[name]
        return (
          <Space size="xs">
            {running ? (
              <Button size="xs" color="warning" loading={pending === 'stopping'} onClick={() => {
                setVmPending((p) => ({ ...p, [name]: 'stopping' }))
                window.caldera.colimaStop(name).catch((e) => {
                  showError(`Failed to stop VM "${name}"`, e)
                  setVmPending((p) => { const next = { ...p }; delete next[name]; return next })
                })
              }}>{pending === 'stopping' ? 'Stopping…' : 'Stop'}</Button>
            ) : (
              <>
                <Button size="xs" color="success" loading={pending === 'starting'} onClick={() => {
                  setVmPending((p) => ({ ...p, [name]: 'starting' }))
                  setDockerReady(false)
                  window.caldera.colimaStart(name).catch((e) => {
                    showError(`Failed to start VM "${name}"`, e)
                    setVmPending((p) => { const next = { ...p }; delete next[name]; return next })
                  })
                }}>{pending === 'starting' ? 'Starting…' : 'Start'}</Button>
                <Button size="xs" color="error" onClick={() => {
                  Modal.confirm({
                    title: 'Delete VM',
                    content: `Delete VM "${name}"? This will destroy all data in the VM including containers and images. This cannot be undone.`,
                    okText: 'Delete',
                    onOk: () => {
                      window.caldera.colimaDelete(name).then(refresh).catch((e) => showError(`Failed to delete VM "${name}"`, e))
                    },
                  })
                }}>Delete</Button>
              </>
            )}
          </Space>
        )
      },
    },
  ]

  const containerColumns: ColumnType<any>[] = [
    { key: 'Names', title: 'Name', dataIndex: 'Names' },
    { key: 'Image', title: 'Image', dataIndex: 'Image' },
    {
      key: 'Status', title: 'Status', dataIndex: 'Status', width: 210,
      render: (value) => <StatusTag status={String(value)} />,
    },
    { key: 'Ports', title: 'Ports', dataIndex: 'Ports' },
    {
      key: 'cpu', title: 'CPU', render: (_value, record) => {
        const s = stats[record.ID]
        return s ? s.cpu : '—'
      },
    },
    {
      key: 'mem', title: 'Memory', render: (_value, record) => {
        const s = stats[record.ID]
        return s ? s.mem : '—'
      },
    },
    {
      key: 'actions', title: '', render: (_value, record) => {
        const running = String(record.State).toLowerCase() === 'running'
        const pending = containerPending[record.ID]
        return (
          <Space size="xs">
            {running ? (
              <Button size="xs" color="warning" loading={pending === 'stopping'} onClick={() => {
                setContainerPending((p) => ({ ...p, [record.ID]: 'stopping' }))
                window.caldera.dockerStop(record.ID).catch((e) => {
                  showError(`Failed to stop container "${record.Names}"`, e)
                  setContainerPending((p) => { const next = { ...p }; delete next[record.ID]; return next })
                })
              }}>{pending === 'stopping' ? 'Stopping…' : 'Stop'}</Button>
            ) : (
              <>
                <Button size="xs" color="success" loading={pending === 'starting'} onClick={() => {
                  setContainerPending((p) => ({ ...p, [record.ID]: 'starting' }))
                  window.caldera.dockerStart(record.ID).catch((e) => {
                    showError(`Failed to start container "${record.Names}"`, e)
                    setContainerPending((p) => { const next = { ...p }; delete next[record.ID]; return next })
                  })
                }}>{pending === 'starting' ? 'Starting…' : 'Start'}</Button>
                <Button size="xs" color="error" onClick={() => {
                  Modal.confirm({
                    title: 'Remove Container',
                    content: `Remove container "${record.Names}"? This cannot be undone.`,
                    okText: 'Remove',
                    onOk: () => { window.caldera.dockerRm(record.ID).then(refresh).catch((e) => showError(`Failed to remove container "${record.Names}"`, e)) },
                  })
                }}>Remove</Button>
              </>
            )}
          </Space>
        )
      },
    },
  ]

  const imageColumns: ColumnType<any>[] = [
    { key: 'Repository', title: 'Repository', dataIndex: 'Repository' },
    { key: 'Tag', title: 'Tag', dataIndex: 'Tag' },
    { key: 'Size', title: 'Size', dataIndex: 'Size' },
    { key: 'Containers', title: 'Containers', dataIndex: 'Containers' },
    { key: 'CreatedSince', title: 'Created', dataIndex: 'CreatedSince' },
    {
      key: 'actions', title: '', render: (_value, record) => (
        <Button size="xs" color="error" onClick={() => {
          Modal.confirm({
            title: 'Remove Image',
            content: `Remove image "${record.Repository}:${record.Tag}"? This cannot be undone.`,
            okText: 'Remove',
            onOk: () => { window.caldera.dockerRmi(record.ID).then(refresh).catch((e) => showError(`Failed to remove image "${record.Repository}:${record.Tag}"`, e)) },
          })
        }}>Remove</Button>
      ),
    },
  ]

  return (
    <Flex direction="column" className="h-screen p-4 gap-4 overflow-auto">
      <Flex justify="end">
        <ThemeController.Swap className="scale-75" />
      </Flex>

      <Flex direction="column" className="gap-2">
        <Title level={5}>Colima VMs</Title>
        <Table
          columns={vmColumns}
          dataSource={vms}
          rowKey={(r) => r.name || r.profile || 'default'}
          striped
          pagination={false}
          size="sm"
        />
      </Flex>

      <Flex direction="column" className="gap-2">
        <Title level={5}>Containers</Title>
        <Table
          columns={containerColumns}
          dataSource={containers}
          rowKey={(r) => r.ID || r.Names}
          striped
          pagination={false}
          size="sm"
          loading={dockerLoading}
          expandable={{
            expandedRowRender: (record) => <ContainerDetail id={record.ID} />,
          }}
        />
      </Flex>

      <Flex direction="column" className="gap-2">
        <Flex justify="between" align="center">
          <Title level={5}>Images</Title>
          <Space size="xs" align="center">
            <Input
              size="sm"
              placeholder="e.g. postgres:16-alpine"
              value={pullImage}
              onChange={(e) => setPullImage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && pullImage.trim() && !pulling) doPull()
              }}
            />
            <Button
              size="sm"
              color="primary"
              loading={pulling}
              disabled={!pullImage.trim()}
              onClick={doPull}
            >{pulling ? 'Pulling…' : 'Pull'}</Button>
            {pulling && <Button size="sm" color="error" onClick={() => {
              pullCancelledRef.current = true
              window.caldera.dockerPullCancel()
              setPulling(false)
            }}>Cancel</Button>}
          </Space>
        </Flex>
        {pulling && <Flex justify="end"><Progress type="primary" className="w-64" /></Flex>}
        <Table
          columns={imageColumns}
          dataSource={images}
          rowKey={(r) => r.ID || `${r.Repository}:${r.Tag}`}
          striped
          pagination={false}
          size="sm"
          loading={dockerLoading}
        />
      </Flex>
    </Flex>
  )
}
