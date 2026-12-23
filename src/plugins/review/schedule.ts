import { formatDate } from '../templates/fill'

// When a card comes back. This is FSRS 6 with its default parameters, which
// estimates how well something is remembered from the answers so far. A card
// comes back on the day when the chance to remember it has dropped to 90%.
// See https://github.com/open-spaced-repetition/py-fsrs.

export const grades = ['again', 'hard', 'good', 'easy'] as const
export type Grade = (typeof grades)[number]
/** Days are written as in 2026-12-22. */
export type Answer = { day: string; grade: Grade }

/** For how many days it is remembered, and how hard that is from 1 to 10. */
type Memory = { stability: number; difficulty: number }

const w = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614,
  0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
]
const forgetting = 0.9 ** (-1 / w[20]) - 1
const longest = 36500

const difficult = (value: number) => Math.min(10, Math.max(1, value))
const firstDifficulty = (grade: number) => w[4] - Math.exp(w[5] * (grade - 1)) + 1

/** `grade` counts from 1, and `days` from the last answer. */
function remember(before: Memory | undefined, grade: number, days: number): Memory {
  if (!before) return { stability: w[grade - 1], difficulty: difficult(firstDifficulty(grade)) }
  const { stability: s, difficulty: d } = before
  const forgotten = 1 - (1 + (forgetting * days) / s) ** -w[20]
  let stability: number
  if (days < 1) {
    const growth = Math.exp(w[17] * (grade - 3 + w[18])) * s ** -w[19]
    stability = s * (grade > 1 ? Math.max(1, growth) : growth)
  } else if (grade > 1) {
    const extra = { 2: w[15], 4: w[16] }[grade] ?? 1
    const growth = Math.exp(w[8]) * (11 - d) * s ** -w[9] * (Math.exp(w[10] * forgotten) - 1)
    stability = s * (1 + growth * extra)
  } else {
    const rest = w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp(w[14] * forgotten)
    stability = Math.min(rest, s / Math.exp(w[17] * w[18]))
  }
  const eased = d - (w[6] * (grade - 3) * (10 - d)) / 9
  return {
    stability: Math.max(0.001, stability),
    difficulty: difficult(w[7] * firstDifficulty(4) + (1 - w[7]) * eased),
  }
}

export function memoryOf(answers: readonly Answer[]) {
  let memory: Memory | undefined
  answers.forEach(({ day, grade }, i) => {
    // After a flight west, the last answer can be from tomorrow.
    const days = i ? Math.max(0, daysBetween(answers[i - 1].day, day)) : 0
    memory = remember(memory, grades.indexOf(grade) + 1, days)
  })
  return memory
}

/** The day after which a card should come back. A forgotten one comes back on the same day. */
export function dueAfter(answers: readonly Answer[]) {
  const last = answers.at(-1)
  if (!last) return undefined
  if (last.grade === 'again') return last.day
  const days = Math.round(memoryOf(answers)!.stability)
  return addDays(last.day, Math.min(longest, Math.max(1, days)))
}

/**
 * The day it is for the person at this device. It begins at four in the
 * morning, so that a late evening is still today and what is due tomorrow is
 * due after waking up.
 */
export function today(now = new Date()) {
  const time = new Date(now)
  time.setHours(time.getHours() - 4)
  return formatDate(time)
}

const oneDay = 24 * 60 * 60 * 1000
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * oneDay).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / oneDay
/** Whether a text is a day that exists. */
export const isDay = (text: string) =>
  /^\d{4}-\d\d-\d\d$/.test(text) && !isNaN(Date.parse(text)) && addDays(text, 0) === text
