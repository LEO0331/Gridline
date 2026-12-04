import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from './Containers/App';

jest.mock('./Components/AccountGate', () => () => null);

const snapshot = {
  observations: [
    ['New Mexico', 'New Mexico grid record', 'GRID', '2026-09-01'],
    ['New Mexico', 'New Mexico power record', 'POWER', '2026-11-01'],
    ['Ohio', 'Ohio grid record', 'GRID', '2026-09-15'],
    ['Texas', 'Texas grid record', 'GRID', '2026-11-02'],
  ].map(([region, title, category, day], index) => ({
    id: `event-${index}`,
    source: 'events',
    type: 'infrastructureEvent',
    retrievedAt: '2026-11-10T12:00:00Z',
    value: {
      region, title, category, publishedAt: `${day}T12:00:00Z`,
      source: 'Fixture', url: `https://example.com/events/${index}`,
    },
  })),
};

beforeEach(() => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(new Date('2026-11-10T12:00:00Z'));
});

afterEach(() => jest.useRealTimers());

test('counts both periods for the selected region and category and opens matching archived events', () => {
  window.history.pushState({}, '', '#events?region=New+Mexico&filter=GRID');
  const { unmount } = render(<App snapshot={snapshot} />);
  const archive = screen.getByRole('button', { name: 'Archive (1)' });
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('New Mexico');
  expect(screen.getByRole('button', { name: 'Recent (0)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('No recent records match these filters.')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'View archived records' }));
  expect(window.location.hash).toBe('#events?region=New+Mexico&filter=GRID&archive=1');
  expect(archive).toHaveAttribute('aria-pressed', 'true');
  expect(archive).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'New Mexico grid record' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Ohio grid record' })).not.toBeInTheDocument();

  unmount();
  render(<App snapshot={snapshot} />);
  expect(screen.getByRole('heading', { name: 'New Mexico grid record' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Clear region' }));
  expect(window.location.hash).toBe('#events?filter=GRID&archive=1');
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'Ohio grid record' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Archive (2)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Recent (1)' })).toBeVisible();
});

test('ignores unknown regions and keeps non-map regions available only in Events', () => {
  window.history.pushState({}, '', '#events?region=Unknown');
  render(<App snapshot={snapshot} />);
  const selector = screen.getByRole('combobox', { name: 'Region' });
  expect(selector).toHaveValue('All regions');
  expect(screen.getByRole('option', { name: 'Arizona' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Texas grid record' })).toBeVisible();

  fireEvent.change(selector, { target: { value: 'New Mexico' } });
  expect(window.location.hash).toBe('#events?region=New+Mexico');
  expect(screen.getByRole('heading', { name: 'New Mexico power record' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Texas grid record' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Infrastructure' }));
  expect(window.location.hash).toBe('#infrastructure');
  expect(screen.getByRole('button', { name: 'All regions' })).toHaveAttribute('aria-pressed', 'true');
});
