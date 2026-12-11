// The site-wide status badge: "tariff refunds | $130.94 billion paid as of 24 Nov 2026", from CBP's latest reported figures.
import { latestFigures } from './data.js';
import { usd, dShort } from './format.js';
import { badgeSvg } from './badge.js';

export const statusBadgeValue = () => (latestFigures?.refundedUsd != null
  ? `${usd(latestFigures.refundedUsd)} paid as of ${dShort(latestFigures.asOf)}`
  : 'status tracked daily');
export const statusBadge = () => badgeSvg('tariff refunds', statusBadgeValue(), latestFigures?.refundedUsd != null ? 'good' : 'none');
