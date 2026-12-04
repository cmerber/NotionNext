import { useEffect, useState } from 'react'

const STORAGE_KEY = 'qcode-multi-timer-v1'
const TIME_FIELDS = [
  ['minutes', '分钟', 999],
  ['seconds', '秒', 59]
]

const inputClass =
  'min-h-[44px] min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-white'
const buttonClass =
  'min-h-[44px] rounded-xl px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50'
const primaryClass = `${buttonClass} bg-indigo-600 text-white hover:bg-indigo-700`
const secondaryClass = `${buttonClass} border border-gray-200 text-gray-700 hover:border-indigo-400 dark:border-gray-600 dark:text-gray-200`

function createTimer(id) {
  return {
    id,
    name: '',
    minutes: '5',
    seconds: '0',
    pausedMs: null,
    endsAt: null
  }
}

function durationMs(timer) {
  const minutes = Number(timer.minutes)
  const seconds = Number(timer.seconds)
  if (
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > 999 ||
    !Number.isInteger(seconds) ||
    seconds < 0 ||
    seconds > 59
  ) {
    return 0
  }

  return (minutes * 60 + seconds) * 1000
}

function remainingMs(timer, now) {
  if (timer.endsAt !== null) return Math.max(0, timer.endsAt - now)
  return timer.pausedMs ?? durationMs(timer)
}

function toggleTimer(timer, now) {
  const left = remainingMs(timer, now)
  if (timer.endsAt !== null && left > 0) {
    return { ...timer, endsAt: null, pausedMs: left }
  }
  const duration = left || durationMs(timer)
  return duration ? { ...timer, endsAt: now + duration, pausedMs: null } : timer
}

function formatTime(milliseconds) {
  const seconds = Math.ceil(milliseconds / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const parts = hours ? [hours, minutes, seconds % 60] : [minutes, seconds % 60]
  return parts.map(value => String(value).padStart(2, '0')).join(':')
}

export default function MultiTimerTool() {
  const [timers, setTimers] = useState(null)
  const [now, setNow] = useState(0)

  useEffect(() => {
    let saved
    try {
      saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY))
    } catch {
      // The timer also works when browser storage is unavailable.
    }
    setNow(Date.now())
    setTimers(Array.isArray(saved) ? saved : [createTimer('first')])
  }, [])

  useEffect(() => {
    if (!timers) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(timers))
    } catch {
      // Keep the timers usable in memory.
    }
  }, [timers])

  const hasRunningTimer = timers?.some(timer => timer.endsAt > now)
  useEffect(() => {
    if (!hasRunningTimer) return
    const refresh = () => setNow(Date.now())
    const interval = window.setInterval(refresh, 200)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [hasRunningTimer])

  if (!timers) return null

  const update = (id, change) => {
    setTimers(current => current.map(timer => timer.id === id ? change(timer) : timer))
  }

  if (!timers) return null

  return (
    <>
      <button
        type='button'
        className={primaryClass}
        onClick={() => {
          const timer = createTimer(window.crypto.randomUUID())
          setTimers(current => [...current, timer])
        }}
      >
        ＋ 添加倒计时
      </button>
      {!timers.length && (
        <p className='mt-4 text-sm text-gray-500 dark:text-gray-400'>
          添加一组倒计时即可开始。
        </p>
      )}
      <div className='mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3'>
        {timers.map((timer, index) => {
          const name = timer.name.trim() || `计时器 ${index + 1}`
          const left = remainingMs(timer, now)
          const running = timer.endsAt !== null && left > 0
          const finished = timer.endsAt !== null && left === 0
          const paused = timer.pausedMs !== null
          const total = durationMs(timer)
          const valid = total > 0
          const progress = valid ? Math.max(0, (total - left) / total) : 0
          const percent = Math.floor(progress * 100)
          const time = formatTime(left)

          return (
            <div
              key={timer.id}
              role='group'
              aria-label={name}
              className={`min-w-0 rounded-2xl border p-4 ${finished ? 'border-orange-300 bg-orange-50 dark:border-orange-800 dark:bg-orange-950/30' : 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/50'}`}
            >
              <div className='flex items-center gap-2'>
                <input
                  type='text'
                  aria-label='计时器名称'
                  placeholder={`计时器 ${index + 1}`}
                  maxLength={40}
                  value={timer.name}
                  onChange={event => {
                    const name = event.target.value
                    update(timer.id, item => ({ ...item, name }))
                  }}
                  className={`${inputClass} w-full font-semibold`}
                />
                <button
                  type='button'
                  aria-label={`删除${name}`}
                  className={`${secondaryClass} w-11 shrink-0 !px-0 text-lg`}
                  onClick={() =>
                    setTimers(current => current.filter(item => item.id !== timer.id))
                  }
                >
                  ×
                </button>
              </div>
              <div className='relative mx-auto mt-4 grid aspect-square w-44 max-w-full place-items-center text-center'>
                <div
                  role='progressbar'
                  aria-label={`${name}已用时间进度`}
                  aria-valuenow={percent}
                  className={`absolute inset-0 rounded-full bg-gray-200 dark:bg-gray-700 ${finished ? 'text-orange-500 dark:text-orange-400' : 'text-indigo-600 dark:text-indigo-400'}`}
                  style={{
                    backgroundImage: `conic-gradient(currentColor ${progress * 360}deg, transparent 0deg)`
                  }}
                />
                <div
                  aria-hidden='true'
                  className='absolute inset-[8px] rounded-full bg-white dark:bg-gray-900'
                />
                <div
                  aria-hidden='true'
                  className='absolute inset-[11px] rounded-full text-gray-300 dark:text-gray-600'
                  style={{
                    backgroundImage: 'repeating-conic-gradient(from -1deg, currentColor 0deg 2deg, transparent 2deg 30deg)',
                    maskImage: 'radial-gradient(farthest-side, transparent calc(100% - 5px), black calc(100% - 4px))'
                  }}
                />
                <div className='relative px-4'>
                  <div
                    role='timer'
                    className={`font-mono font-bold tabular-nums text-gray-900 dark:text-white ${time.length > 5 ? 'text-2xl' : 'text-3xl'}`}
                  >
                    {time}
                  </div>
                  <p
                    role='status'
                    className={`mt-1 text-sm ${finished ? 'font-bold text-orange-800 dark:text-orange-300' : 'text-gray-600 dark:text-gray-300'}`}
                  >
                    {finished && <span className='sr-only'>{name}，</span>}
                    {finished
                      ? '时间到'
                      : running
                        ? '倒计时中'
                        : paused
                          ? '已暂停'
                          : valid
                            ? '待开始'
                            : '请输入有效时长'}
                  </p>
                  {valid && (
                    <p aria-hidden='true' className='mt-1 text-xs tabular-nums text-gray-500 dark:text-gray-400'>
                      已用 {percent}%
                    </p>
                  )}
                </div>
              </div>
              <div className='mt-4 grid grid-cols-2 gap-2'>
                {TIME_FIELDS.map(([field, label, max]) => (
                  <label
                    key={field}
                    className='space-y-1 text-sm text-gray-600 dark:text-gray-300'
                  >
                    <span>{label}</span>
                    <input
                      type='number'
                      inputMode='numeric'
                      min={0}
                      max={max}
                      step={1}
                      disabled={running || paused}
                      value={timer[field]}
                      onChange={event => {
                        const value = event.target.value
                        update(timer.id, item => ({
                          ...item,
                          [field]: value,
                          endsAt: null
                        }))
                      }}
                      className={`${inputClass} w-full`}
                    />
                  </label>
                ))}
              </div>
              {!valid && <p className='mt-2 text-xs text-red-700 dark:text-red-300'>请输入有效时长，分钟为 0–999，秒为 0–59，总时长至少 1 秒。</p>}
              <div className='mt-4 flex flex-wrap gap-2'>
                <button
                  type='button'
                  disabled={!valid}
                  className={primaryClass}
                  onClick={() => {
                    const time = Date.now()
                    setNow(time)
                    update(timer.id, item => toggleTimer(item, time))
                  }}
                >
                  {running ? '暂停' : paused ? '继续' : finished ? '重新开始' : '开始'}
                </button>
                <button
                  type='button'
                  disabled={!running && !paused && !finished}
                  className={secondaryClass}
                  onClick={() =>
                    update(timer.id, item => ({
                      ...item,
                      pausedMs: null,
                      endsAt: null
                    }))
                  }
                >
                  重置
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
