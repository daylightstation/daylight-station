// IndexCard.jsx — one card in an admin index grid (lists, agendas): an icon,
// a title with an optional line under it, and small badges at the right.
// The whole card is the link. Styled by `.list-card` in ContentLists.scss.
import React from 'react';
import { Link } from 'react-router-dom';
import { Card, Group, Text } from '@mantine/core';
import './ContentLists.scss';

export default function IndexCard({ to, icon, title, description, badges, testId }) {
  return (
    <Card
      shadow="sm"
      padding="lg"
      radius="md"
      withBorder
      className="list-card"
      component={Link}
      to={to}
      data-testid={testId}
    >
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
          {icon}
          <div style={{ minWidth: 0, flex: 1 }}>
            <Text fw={500} truncate>{title}</Text>
            {description && (
              <Text size="xs" c="dimmed" lineClamp={1}>{description}</Text>
            )}
          </div>
        </Group>
        {badges && <Group gap="xs" wrap="nowrap">{badges}</Group>}
      </Group>
    </Card>
  );
}
