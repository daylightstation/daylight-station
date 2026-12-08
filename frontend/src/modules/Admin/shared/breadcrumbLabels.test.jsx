import React from 'react';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import AdminHeader from '../AdminHeader.jsx';
import { BreadcrumbLabelsProvider, useBreadcrumbLabel } from './breadcrumbLabels.jsx';

function Register({ path, label }) {
  useBreadcrumbLabel(path, label);
  return null;
}

function tree(path, children) {
  return (
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[path]}>
        <BreadcrumbLabelsProvider>
          <AdminHeader opened={false} toggle={() => {}} />
          {children}
        </BreadcrumbLabelsProvider>
      </MemoryRouter>
    </MantineProvider>
  );
}

function renderHeaderAt(path, children = null) {
  return render(tree(path, children));
}

const crumbs = () => screen.getByLabelText('Breadcrumb').textContent;

describe('breadcrumb labels', () => {
  it('uses a registered label for a path', () => {
    renderHeaderAt(
      '/admin/content/agendas/series-a',
      <Register path="/admin/content/agendas/series-a" label="Family Night" />,
    );
    expect(crumbs()).toBe('Admin/Content/Agendas/Family Night');
  });

  it('hides a crumb registered as null and never shows an opaque id', () => {
    renderHeaderAt(
      '/admin/content/agendas/series-a/plans/ap_0123456789abcdef0123456789abcdef',
      <>
        <Register path="/admin/content/agendas/series-a" label="Family Night" />
        <Register path="/admin/content/agendas/series-a/plans" label={null} />
      </>,
    );
    const text = crumbs();
    expect(text).not.toMatch(/ap_0123/i);
    expect(text).not.toMatch(/Plans/);
    expect(text).toContain('Family Night');
  });

  it('shows a registered date in place of the last id', () => {
    const plan = '/admin/content/agendas/series-a/plans/ap_0123456789abcdef0123456789abcdef';
    renderHeaderAt(plan, (
      <>
        <Register path="/admin/content/agendas/series-a" label="Family Night" />
        <Register path="/admin/content/agendas/series-a/plans" label={null} />
        <Register path={plan} label="Sun Dec 13" />
      </>
    ));
    expect(crumbs()).toBe('Admin/Content/Agendas/Family Night/Sun Dec 13');
    expect(screen.getByText('Sun Dec 13')).toHaveAttribute('aria-current', 'page');
  });

  it('drops the label when the page unmounts', () => {
    const path = '/admin/content/agendas/series-a';
    const view = renderHeaderAt(path, <Register path={path} label="Family Night" />);
    expect(crumbs()).toContain('Family Night');
    view.rerender(tree(path, null));
    expect(crumbs()).toBe('Admin/Content/Agendas/Series a');
  });

  it('renders an unregistered opaque id as an ellipsis', () => {
    renderHeaderAt('/admin/things/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d');
    expect(crumbs()).toBe('Admin/Things/…');
  });

  it('renders an id with a word prefix as an ellipsis', () => {
    renderHeaderAt('/admin/things/migration-3ab790f41cc59b01cbf7f1f608cf9747');
    expect(crumbs()).toBe('Admin/Things/…');
  });

  it('leaves ordinary segments as they are today', () => {
    renderHeaderAt('/admin/content/lists/menus');
    expect(crumbs()).toBe('Admin/Content/Lists/Menus');
  });
});
