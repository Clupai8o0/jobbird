'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { Play, Square, Check, X } from 'lucide-react'
import { startRun, stopRun, getRunStatus } from '@/lib/api'
import type { RunStatus } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'

const ALL_SOURCES = [
  'indeed',
  'seek',
  'deakin_talent',
  'employer_pages',
  'gradconnection',
  'meetup',
  'eventbrite',
]

function getLineColor(line: string): string {
  const upper = line.toUpperCase()
  if (upper.includes('ERROR') || upper.includes('CRITICAL') || upper.includes('FAILED')) {
    return '#ff6161'
  }
  if (upper.includes('WARN')) return '#ffc533'
  if (upper.includes('SUCCESS') || upper.includes('COMPLETE')) return '#59d499'
  return '#9c9c9d'
}

export default function RunPage() {
  // Default to Deakin Talent only — the current single-source scope. Other
  // sources are still selectable here, but start unchecked so a Run from the
  // dashboard doesn't silently widen scope. See @/lib/features ACTIVE_SOURCES.
  const [selectedSources, setSelectedSources] = useState<string[]>(['deakin_talent'])
  const [dryRun, setDryRun] = useState(false)
  const [dateOverride, setDateOverride] = useState('')
  const [status, setStatus] = useState<RunStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [showStopModal, setShowStopModal] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const consoleRef = useRef<HTMLDivElement>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const s = await getRunStatus()
      setStatus(s)
      // Auto-scroll console
      if (consoleRef.current) {
        consoleRef.current.scrollTop = consoleRef.current.scrollHeight
      }
      // Stop polling when finished
      if (s.exit_code !== undefined && pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    } catch {
      // ignore poll errors
    }
  }, [])

  // Initial status load
  useEffect(() => {
    async function init() {
      setLoading(true)
      try {
        const s = await getRunStatus()
        setStatus(s)
        if (s.running) {
          pollRef.current = setInterval(fetchStatus, 1000)
        }
      } catch {
        // no run yet
      } finally {
        setLoading(false)
      }
    }
    init()
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [fetchStatus])

  function toggleSource(src: string) {
    setSelectedSources((prev) =>
      prev.includes(src) ? prev.filter((s) => s !== src) : [...prev, src]
    )
  }

  async function handleStart() {
    setStarting(true)
    try {
      await startRun({
        dry_run: dryRun,
        sources: selectedSources,
        date: dateOverride || undefined,
      })
      setToast({ message: 'Run started', type: 'success' })
      // Start polling
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = setInterval(fetchStatus, 1000)
      // Fetch immediately
      await fetchStatus()
    } catch (e) {
      setToast({
        message: e instanceof Error ? e.message : 'Failed to start run',
        type: 'error',
      })
    } finally {
      setStarting(false)
    }
  }

  async function handleStop() {
    setShowStopModal(false)
    setStopping(true)
    try {
      await stopRun()
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
      await fetchStatus()
      setToast({ message: 'Run stopped', type: 'success' })
    } catch (e) {
      setToast({
        message: e instanceof Error ? e.message : 'Failed to stop run',
        type: 'error',
      })
    } finally {
      setStopping(false)
    }
  }

  const isRunning = status?.running === true
  const isDone = status !== null && !status.running && status.exit_code !== undefined
  const succeeded = isDone && status.exit_code === 0

  return (
    <div className="p-6 max-w-4xl">
      <h1 className="text-xl font-semibold text-ink mb-6">Run Scraper</h1>

      {/* Config Form */}
      <div className="bg-surface border border-hairline rounded-lg p-5 mb-5">
        <h2 className="text-xs text-mute uppercase tracking-widest font-semibold mb-4">
          Sources
        </h2>
        <div className="space-y-1 mb-5">
          {ALL_SOURCES.map((src) => {
            const checked = selectedSources.includes(src)
            return (
              <label
                key={src}
                className={`flex items-center gap-3 px-3 py-2 rounded-md cursor-pointer transition-colors ${
                  checked ? 'bg-surface-card' : 'hover:bg-surface-card/50'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                    checked
                      ? 'bg-accent-green border-accent-green'
                      : 'border-hairline bg-surface-elevated'
                  }`}
                >
                  {checked && <Check size={10} className="text-canvas" strokeWidth={3} />}
                </div>
                <input
                  type="checkbox"
                  className="hidden"
                  checked={checked}
                  onChange={() => toggleSource(src)}
                />
                <span className="text-sm text-body">{src}</span>
              </label>
            )
          })}
        </div>

        <div className="flex items-center gap-6 pt-4 border-t border-hairline">
          {/* Dry Run Toggle */}
          <label className="flex items-center gap-3 cursor-pointer">
            <div
              onClick={() => setDryRun(!dryRun)}
              className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                dryRun ? 'bg-accent-yellow/30' : 'bg-hairline'
              }`}
            >
              <div
                className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${
                  dryRun
                    ? 'left-4 bg-accent-yellow'
                    : 'left-0.5 bg-ash'
                }`}
              />
            </div>
            <div>
              <p className="text-sm text-body font-medium">Dry Run</p>
              <p className="text-xs text-ash">Won&apos;t write to vault</p>
            </div>
          </label>

          {/* Date Override */}
          <div className="flex-1">
            <label className="block text-xs text-mute mb-1">Date Override (optional)</label>
            <input
              type="date"
              value={dateOverride}
              onChange={(e) => setDateOverride(e.target.value)}
              className="bg-surface-elevated border border-hairline rounded-md px-3 py-1.5 text-sm text-ink focus:outline-none focus:border-hairline-strong"
            />
          </div>
        </div>
      </div>

      {/* Run Controls */}
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={handleStart}
          disabled={isRunning || starting || selectedSources.length === 0}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-md text-sm font-semibold transition-all ${
            isRunning || starting || selectedSources.length === 0
              ? 'bg-surface-elevated text-ash cursor-not-allowed opacity-50'
              : 'bg-primary text-on-primary hover:bg-primary-active clay-button cursor-pointer'
          }`}
        >
          {starting ? (
            <LoadingSpinner size={14} />
          ) : (
            <Play size={14} />
          )}
          {starting ? 'Starting...' : 'Start Run'}
        </button>

        {isRunning && (
          <button
            onClick={() => setShowStopModal(true)}
            disabled={stopping}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md text-sm font-semibold transition-all bg-accent-red/10 text-accent-red hover:bg-accent-red/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {stopping ? <LoadingSpinner size={14} /> : <Square size={14} />}
            {stopping ? 'Stopping...' : 'Stop Run'}
          </button>
        )}

        {selectedSources.length === 0 && (
          <p className="text-xs text-accent-red">Select at least one source</p>
        )}
      </div>

      {/* Console */}
      <div className="bg-surface-card border border-hairline rounded-lg overflow-hidden">
        {/* Console header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline">
          <span className="text-xs text-mute font-mono">Output</span>
          {loading && <LoadingSpinner size={12} />}
        </div>

        {/* Log lines */}
        <div
          ref={consoleRef}
          className="font-mono text-xs p-4 h-72 overflow-y-auto space-y-0.5"
          style={{ scrollBehavior: 'smooth' }}
        >
          {!status || status.log.length === 0 ? (
            <span className="text-ash">
              {isRunning ? 'Waiting for output...' : 'No output. Start a run to see logs here.'}
              <span className="cursor-blink ml-0.5">▌</span>
            </span>
          ) : (
            status.log.map((line, i) => (
              <div key={i} style={{ color: getLineColor(line) }}>
                {line}
              </div>
            ))
          )}
        </div>

        {/* Status bar */}
        <div className="flex items-center gap-2.5 px-4 py-2.5 border-t border-hairline bg-canvas">
          {isRunning ? (
            <>
              <LoadingSpinner size={13} />
              <span className="text-xs text-mute">
                Running since {status?.started_at ? new Date(status.started_at).toLocaleTimeString() : '...'}
              </span>
            </>
          ) : isDone ? (
            <>
              {succeeded ? (
                <Check size={13} className="text-accent-green" />
              ) : (
                <X size={13} className="text-accent-red" />
              )}
              <span
                className={`text-xs font-medium ${
                  succeeded ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {succeeded ? 'Completed successfully' : `Failed (exit ${status?.exit_code})`}
              </span>
            </>
          ) : (
            <span className="text-xs text-ash">Ready</span>
          )}
        </div>
      </div>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}

      {/* Stop confirmation modal */}
      {showStopModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-surface border border-hairline rounded-xl shadow-2xl p-6 max-w-sm w-full mx-4">
            <div className="flex items-start gap-3 mb-4">
              <div className="flex-shrink-0 w-9 h-9 rounded-full bg-accent-red/10 flex items-center justify-center">
                <Square size={16} className="text-accent-red" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink">Stop this run?</h3>
                <p className="text-xs text-mute mt-1">
                  The run will be terminated immediately. All data collected so far will be lost and no brief will be saved.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setShowStopModal(false)}
                className="px-4 py-2 rounded-md text-sm font-medium text-body hover:bg-surface-elevated transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleStop}
                className="px-4 py-2 rounded-md text-sm font-semibold bg-accent-red text-white hover:bg-accent-red/90 transition-colors cursor-pointer"
              >
                Stop Run
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
