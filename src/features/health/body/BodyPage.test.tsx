import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { BodyProfile, BodyRepo, BodyStatus, Measurement, NewMeasurement } from '../data/body-repo'
import { BodyPage } from './BodyPage'

const today = '2026-12-28'
const empty: BodyStatus = { profile: null, age: null, measured_on: null, weight_kg: null, week_avg: null, bmi: null, bmi_category: null }
const profile: BodyProfile = { sex: 'male', birth_on: '1986-05-10', height_cm: 180, activity: 'moderate' }
const full: BodyStatus = { profile, age: 40, measured_on: today, weight_kg: 80, week_avg: 81, bmi: 24.7, bmi_category: 'normal' }
const day = (measured_on: string, weight_kg: number, week_avg = weight_kg, extra: Partial<Measurement> = {}): Measurement =>
  ({ id: measured_on, measured_on, weight_kg, week_avg, waist_cm: null, body_fat_pct: null, ...extra })

async function renderPage(status: BodyStatus = empty, measurements: Measurement[] = []) {
  const calls = { from: [] as string[], logged: [] as NewMeasurement[], profiles: [] as BodyProfile[], removed: [] as string[] }
  const repo: BodyRepo = {
    load: async (from) => { calls.from.push(from); return { status, measurements } },
    log: async (m) => { calls.logged.push(m) },
    saveProfile: async (p) => { calls.profiles.push(p) },
    remove: async (id) => { calls.removed.push(id) },
  }
  render(<QueryClientProvider client={new QueryClient()}><BodyPage repo={repo} today={today} /></QueryClientProvider>)
  await screen.findByRole('form', { name: 'Log weight' })
  return calls
}

describe('BodyPage', () => {
  it('starts empty: says what to do first and opens the profile form', async () => {
    const calls = await renderPage()
    expect(calls.from).toEqual(['2026-09-30']) // 90 days, today included
    expect(screen.getByText('No weight logged yet.')).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Body profile' })).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows the latest weight, its average and BMI in words', async () => {
    await renderPage(full, [day('2026-12-01', 83, 83), day(today, 80, 81)])
    expect(screen.getByText('Weight').nextSibling).toHaveTextContent('80 kg')
    expect(screen.getByText('7-day average', { selector: 'dt' }).nextSibling).toHaveTextContent('81 kg')
    expect(screen.getByText('BMI').nextSibling).toHaveTextContent('24.7 · Normal weight')
    expect(screen.getByText(/can't tell muscle from fat/)).toBeInTheDocument()
    expect(screen.getByText('Your average is down 2 kg since Dec 1, 2026.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Weight from Dec 1, 2026 to Dec 28, 2026/ })).toBeInTheDocument()
  })

  it('asks for the profile when there is a weight but no BMI', async () => {
    await renderPage({ ...empty, measured_on: today, weight_kg: 80, week_avg: 80 }, [day(today, 80)])
    expect(screen.getByText('Fill in your profile below to see your BMI.')).toBeInTheDocument()
    expect(screen.getByText('Log your weight on another day to see the line.')).toBeInTheDocument()
  })

  it('logs a weight, leaving out what was not measured', async () => {
    const calls = await renderPage(full, [day(today, 80)])
    const form = within(screen.getByRole('form', { name: 'Log weight' }))
    await userEvent.type(form.getByLabelText('Weight (kg)'), '79,6')
    await userEvent.type(form.getByLabelText('Waist (cm, optional)'), '88')
    await userEvent.click(form.getByRole('button', { name: 'Log weight' }))
    expect(calls.logged).toEqual([{ measured_on: today, weight_kg: 79.6, waist_cm: 88 }])
    await waitFor(() => expect(form.getByLabelText('Weight (kg)')).toHaveValue(''))
  })

  it.each([
    [{ weight: '' }, 'Weight must be between 20 and 500 kg.'],
    [{ weight: '800' }, 'Weight must be between 20 and 500 kg.'],
    [{ weight: '80', waist: '5' }, 'Waist must be between 30 and 300 cm.'],
    [{ weight: '80', fat: '90' }, 'Body fat must be between 2 and 75%.'],
  ])('rejects %j', async (input: { weight: string; waist?: string; fat?: string }, message) => {
    const calls = await renderPage()
    const form = within(screen.getByRole('form', { name: 'Log weight' }))
    if (input.weight) await userEvent.type(form.getByLabelText('Weight (kg)'), input.weight)
    if (input.waist) await userEvent.type(form.getByLabelText('Waist (cm, optional)'), input.waist)
    if (input.fat) await userEvent.type(form.getByLabelText('Body fat (%, optional)'), input.fat)
    await userEvent.click(form.getByRole('button', { name: 'Log weight' }))
    expect(form.getByRole('alert')).toHaveTextContent(message)
    expect(calls.logged).toEqual([])
  })

  it('saves the profile', async () => {
    const calls = await renderPage()
    const form = within(screen.getByRole('form', { name: 'Body profile' }))
    await userEvent.click(form.getByRole('button', { name: 'Save profile' }))
    expect(form.getByRole('alert')).toHaveTextContent('Choose your sex. The calorie formula needs it.')
    await userEvent.selectOptions(form.getByLabelText('Sex'), 'male')
    await userEvent.type(form.getByLabelText('Birth date'), '1986-05-10')
    await userEvent.type(form.getByLabelText('Height (cm)'), '180')
    await userEvent.selectOptions(form.getByLabelText('Activity'), 'moderate')
    await userEvent.click(form.getByRole('button', { name: 'Save profile' }))
    expect(calls.profiles).toEqual([profile])
  })

  it('shows a saved profile as one line, editable', async () => {
    await renderPage(full, [])
    expect(screen.getByText('Male · 40 years · 180 cm · Moderately active')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Body profile' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    expect(within(screen.getByRole('form', { name: 'Body profile' })).getByLabelText('Height (cm)')).toHaveValue('180')
  })

  it('lists measurements newest first, 10 until asked, and deletes after confirming', async () => {
    const days = Array.from({ length: 12 }, (_, i) => day(`2026-12-${String(i + 1).padStart(2, '0')}`, 80 + i))
    days.push(day(today, 79, 79, { waist_cm: 88, body_fat_pct: 21.5 }))
    const calls = await renderPage(full, days)
    const list = screen.getByRole('list', { name: 'Measurements' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(10)
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Dec 28, 202679 kgwaist 88 cm · body fat 21.5%')
    await userEvent.click(screen.getByRole('button', { name: 'Show all 13' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(13)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Dec 28, 2026' }))
    expect(calls.removed).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(calls.removed).toEqual([today])
  })
})
