import React from 'react';
import './LoudounPermitTimeline.css';

const milestones = [
  {
    url: 'https://www.loudoun.gov/m/newsflash/home/detail/10874',
    label: 'Board agrees to consider a pause',
    labelZh: '董事會同意審議暫緩提案',
  },
  {
    url: 'https://www.loudoun.gov/m/newsflash/home/detail/10938',
    label: 'Discussion of the proposal deferred',
    labelZh: '暫緩提案延後審議',
  },
  {
    url: 'https://www.loudoun.gov/m/newsflash/home/detail/10993',
    label: 'Board votes to pause certain applications',
    labelZh: '董事會表決暫緩審議部分申請',
  },
];

export default function LoudounPermitTimeline({ events, region, filter, zh }) {
  if (region !== 'All regions' && region !== 'Northern Virginia') return null;
  if (filter !== 'All evidence' && filter !== 'PERMIT') return null;

  const records = new Map(events.map(event => [event.url, event]));
  const availableMilestones = milestones.filter(milestone => records.has(milestone.url));
  if (!availableMilestones.length) return null;

  return <section className="loudoun-timeline" aria-labelledby="loudoun-timeline-heading">
    <h2 id="loudoun-timeline-heading">{zh ? '勞登郡申請暫緩審議時間軸' : 'Loudoun County application pause timeline'}</h2>
    <p>{zh ? '各日期及連結均指向已驗證的郡政府公告。' : 'Dates and links are for verified county notices.'}</p>
    <ol>
      {availableMilestones.map(milestone => {
        const { url, label, labelZh } = milestone;
        const { publishedAt } = records.get(url);
        const date = publishedAt.slice(0, 10);
        return <li key={url}>
          <time dateTime={date}>{date}</time>
          <a href={url} target="_blank" rel="noopener noreferrer">{zh ? labelZh : label}</a>
        </li>;
      })}
    </ol>
  </section>;
}
