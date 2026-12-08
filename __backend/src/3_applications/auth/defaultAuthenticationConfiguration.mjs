export function createDefaultAuthenticationConfiguration(jwtSecret) {
  return {
    roles: {
      sysadmin: { apps: ['*'] },
      admin: { apps: ['admin', 'finance', 'config', 'scheduler', 'devices', 'members', 'state-gates'] },
      parent: { apps: ['fitness', 'finance', 'lifelog', 'state-gates'] },
      member: { apps: ['fitness', 'lifelog', 'state-gates'] },
      kiosk: { apps: ['tv', 'office', 'content', 'display', 'play', 'queue', 'stream', 'canvas', 'device', 'fitness', 'finance', 'lifelog', 'state-gates'] },
    },
    household_roles: {
      default: ['kiosk'],
    },
    app_routes: {
      admin: ['admin/*', 'pressure-mats/*'],
      finance: ['finance/*'],
      config: ['config/*'],
      scheduler: ['scheduling/*'],
      fitness: ['fitness/*'],
      lifelog: ['lifelog/*'],
      tv: ['list/*', 'play/*', 'queue/*', 'stream/*'],
      office: ['display/*', 'canvas/*'],
      content: ['content/*'],
      device: ['device/*'],
      'state-gates': ['state-gates/*', 'entitlements/*'],
    },
    jwt: {
      issuer: 'daylight-station',
      expiry: '10y',
      algorithm: 'HS256',
      secret: jwtSecret,
    },
  };
}

/**
 * Preserve authored authentication configuration while ensuring a built-in
 * capability's routes are never left unmapped (unmapped routes are public in
 * permissionGate) and the household roles can reach them. Existing households
 * pick this up before their YAML is next saved through the admin surface.
 */
function withCapabilityRoutes(configuration, { app, routes, roleIds = ['admin', 'parent', 'member', 'kiosk'] }) {
  const roles = Object.fromEntries(Object.entries(configuration.roles ?? {}).map(([id, definition]) => {
    const apps = [...new Set(definition.apps ?? [])];
    if (roleIds.includes(id)) apps.push(app);
    return [id, { ...definition, apps: [...new Set(apps)] }];
  }));
  return {
    ...configuration,
    roles,
    app_routes: {
      ...(configuration.app_routes ?? {}),
      [app]: routes,
    },
  };
}

/** State Gates and entitlement routes (see withCapabilityRoutes). */
export function withStateGatesAuthenticationConfiguration(configuration = {}) {
  return withCapabilityRoutes(configuration, { app: 'state-gates', routes: ['state-gates/*', 'entitlements/*'] });
}

/**
 * The location routes a phone calls with its own device credential. The
 * permission gate passes them to the location router when the request names a
 * fleet device and carries a bearer token (permissionGate `deviceRoutes`), so a
 * phone that reaches the house from outside its network is answered by the
 * router's device check rather than refused for having no household role.
 */
export const LOCATION_DEVICE_ROUTES = Object.freeze([
  'POST location/points',
  'GET location/places',
  'GET location/*/timeline',
]);

/**
 * Location routes (see withCapabilityRoutes). The location router still checks
 * every caller itself: a phone's device token and user binding, a browser's
 * own user, a parent or admin for place edits. Its phone routes are listed in
 * `device_routes` (LOCATION_DEVICE_ROUTES).
 */
export function withLocationAuthenticationConfiguration(configuration = {}) {
  const withRoutes = withCapabilityRoutes(configuration, { app: 'location', routes: ['location/*'] });
  return {
    ...withRoutes,
    device_routes: [...new Set([...(configuration.device_routes ?? []), ...LOCATION_DEVICE_ROUTES])],
  };
}
