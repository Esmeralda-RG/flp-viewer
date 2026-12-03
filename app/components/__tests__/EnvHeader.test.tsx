import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import EnvHeader from '../environment/EnvHeader'

describe('EnvHeader', () => {
  it.each([
    'reset vista',
    'editar init-env',
    'Pantalla completa',
  ])('hides the "%s" button when count is 0 and its callback is absent', (buttonName) => {
    render(<EnvHeader count={0} onReset={vi.fn()} />)
    expect(screen.queryByRole('button', { name: buttonName })).not.toBeInTheDocument()
  })

  it('shows the reset button and calls onReset', async () => {
    const onReset = vi.fn()
    render(<EnvHeader count={2} onReset={onReset} />)
    await userEvent.click(screen.getByRole('button', { name: 'reset vista' }))
    expect(onReset).toHaveBeenCalledOnce()
  })

  it('shows the expand button and calls onToggleExpand', async () => {
    const onToggleExpand = vi.fn()
    render(<EnvHeader count={0} onReset={vi.fn()} expanded onToggleExpand={onToggleExpand} />)
    await userEvent.click(screen.getByRole('button', { name: 'Salir de pantalla completa' }))
    expect(onToggleExpand).toHaveBeenCalledOnce()
  })
})
