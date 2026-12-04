import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import LoudounPermitTimeline from './LoudounPermitTimeline';

const base = 'https://www.loudoun.gov/m/newsflash/home/detail/';
const proposal = { url: `${base}10874`, publishedAt: '2026-09-17T00:00:00Z', archived: true };
const deferral = { url: `${base}10938`, publishedAt: '2026-10-20T00:00:00Z', archived: true };
const vote = { url: `${base}10993`, publishedAt: '2026-11-18T00:00:00Z', archived: false };

test('orders original county notices across Recent and Archive', () => {
  render(<LoudounPermitTimeline events={[vote, deferral, proposal]} region="All regions" filter="All evidence" />);

  const timeline = screen.getByRole('region', { name: 'Loudoun County application pause timeline' });
  expect(within(timeline).getAllByRole('link').map(link => link.getAttribute('href')))
    .toEqual([proposal.url, deferral.url, vote.url]);
  expect(within(timeline).getByText('2026-11-18')).toHaveAttribute('datetime', '2026-11-18');
});

test('only shows milestones present in the verified records and respects event filters', () => {
  const { rerender } = render(<LoudounPermitTimeline events={[proposal]} region="Northern Virginia" filter="PERMIT" zh />);

  const timeline = screen.getByRole('region', { name: '勞登郡申請暫緩審議時間軸' });
  expect(within(timeline).getByRole('link', { name: '董事會同意審議暫緩提案' })).toHaveAttribute('href', proposal.url);
  expect(within(timeline).getAllByRole('link')).toHaveLength(1);

  rerender(<LoudounPermitTimeline events={[proposal]} region="Texas" filter="All evidence" />);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();

  rerender(<LoudounPermitTimeline events={[proposal]} region="All regions" filter="GRID" />);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});
