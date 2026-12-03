// A single switch for the build, server and container entrypoint. Only the explicit value 1 enables sync.
export const familySyncEnabled = (env = process.env) => env.MINITANDEM_FAMILY_SYNC === '1';
// Whether the page offers the calendar subscription. The feed (/api/v1/calendar.ics) exists only where server.mjs answers, so the page
// shows the button only in a build made for it: the image sets MINITANDEM_CALENDAR_FEED=1 (Dockerfile). A build for a static host and the
// builds of the browser checks leave it out. Only the explicit value 1 enables it; the route itself answers either way.
export const calendarFeedEnabled = (env = process.env) => env.MINITANDEM_CALENDAR_FEED === '1';
// Whether the page shows the weather. The forecast comes from this service (/api/v1/weather, weather.mjs), so, as with the calendar, only a
// build made for it says so: the image sets MINITANDEM_WEATHER=1 (Dockerfile); static builds and the browser checks leave it out.
// Only the explicit value 1 enables it; the route itself answers either way.
export const weatherEnabled = (env = process.env) => env.MINITANDEM_WEATHER === '1';
