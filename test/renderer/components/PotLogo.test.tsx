/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PotLogoMark } from '@/components/PotLogo'

describe('PotLogoMark', () => {
  it('renders the original titlebar hex relic mark', () => {
    render(<PotLogoMark title="Pot logo" />)

    const logo = screen.getByRole('img', { name: 'Pot logo' })
    expect(logo.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(logo.querySelector('[data-logo-part="hex-shell"]')).not.toBeNull()
    expect(logo.querySelector('[data-logo-part="relic-core"]')).not.toBeNull()
  })
})
