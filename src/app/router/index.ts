/** Public router API of the application layer (design §9.1). */
export {
  ROUTES,
  isCurrentRoute,
  isLeavingSimulator,
  pageTitle,
  parseHash,
  type RouteId,
  type RouteMatch,
} from './routes';
export { useHashRoute } from './use-hash-route';
export { MAIN_CONTENT_ID, useFocusHeadingOnMount, useRouteFocus } from './use-route-focus';
