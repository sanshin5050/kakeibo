import { render, screen } from '@testing-library/preact';
import { describe, it, expect } from 'vitest';
import { App } from '../../src/ui/App';

describe('App', () => {
  it('renders app title', () => {
    render(<App services={null} />);
    expect(screen.getByRole('heading', { name: '家計簿' })).toBeTruthy();
  });
});
