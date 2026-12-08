# ChitFund Web Application

A modern, responsive web application for managing chit funds with full API integration.

## Features

- **Authentication**: Email-based OTP login system
- **Dashboard**: Overview of chits and statistics
- **Chit Management**: Create, view, and manage chit funds
- **Member Management**: Invite and manage chit members
- **Responsive Design**: Works on desktop, tablet, and mobile devices
- **Real-time API Integration**: Connects to the ChitFund backend API

## Technology Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript
- **UI**: Modern responsive design with CSS Grid and Flexbox
- **API**: REST API integration with fetch
- **Icons**: Font Awesome 6
- **Development Server**: Python HTTP server

## Getting Started

For a standalone demo, run `python3 web/server.py` from the repository root, open
[http://localhost:8080](http://localhost:8080), and select **Explore the demo**.
Python 3 is the only prerequisite for this mode.

For live data, stop the Python server and follow the [live backend setup](../DEVELOPMENT.md#live-backend-and-web-ui).
The backend serves the web assets and API on the same origin; no separate web server or JavaScript configuration change is needed.

## File Structure

```
web/
├── index.html              # Main HTML file
├── css/
│   └── styles.css          # All CSS styles
├── js/
│   ├── app.js              # Main application logic
│   ├── api.js              # API client and utilities
│   ├── auth.js             # Authentication handling
│   ├── chits.js            # Chit management functionality
│   └── utils.js            # Utility functions
├── pages/                  # Additional HTML pages (if needed)
├── server.py               # Development HTTP server
└── README.md               # This file
```

## Features in Detail

### Authentication
- Email-based login with OTP verification
- Secure token storage and management
- Auto-logout on token expiration

### Dashboard
- Overview of user's chits
- Quick statistics and metrics
- Easy navigation to key features

### Chit Management
- Create new chits with validation
- View list of all user's chits
- Detailed chit information
- Member invitation system

### User Experience
- Light fintech workspace with emerald accents, a desktop sidebar, and compact mobile navigation
- Dashboard fund-size overview (not an account balance), status metrics, and quick access to chits
- Search chits by name and filter by status; both filters work together
- Two-column fund creation form with a live monthly contribution estimate
- Consistent member, payment, invitation, and connection settings panels
- Keyboard-accessible data switches, skip link, visible focus, labeled OTP inputs, and reduced-motion support
- Loading states and success/error feedback visible in the active workspace

Use **Explore the demo** on the sign-in screen to try the interface without a backend.
Demo data is explicitly labeled; switching to live data retains the existing re-authentication flow.
The contribution preview divides the fund amount by member count and excludes fees or adjustments.

## API Integration

The web application integrates with the following backend endpoints:

### Interactive API Explorer

Open **API Explorer** from the sign-in page or workspace navigation, or visit
[/api-docs.html](http://localhost:8080/api-docs.html) on the live backend.
The testing page contains a union of 26 operations from the latest Ktor and
ASP.NET Core hosts: system health/readiness, OTP login, refresh/logout, OAuth,
profile read/update, and chit creation, invitations, joining, member review,
starting, monthly ledgers, bidding, and settlement.
Older hosts may not implement every operation or example field. Requests and
examples are editable so the same explorer can target either host/version.

- Filter operations, expand a row, edit path/query parameters or the JSON body, and select **Execute**.
- The backend URL defaults to the page's origin. The Python demo server serves the explorer but does **not** implement the APIs; point it at a running backend.
- Paste an access token or verify an OTP to capture the token pair. Protected operations send the bearer token; public operations do not. Tokens remain in this tab's memory, are not shared with the app session, and are cleared when changing the backend URL.
- For refresh/logout, select **Use captured refresh token**, then **Execute**. Refresh rotates the tokens; logout revokes the supplied refresh token. No automatic refresh or retries hide the actual API response.
- View the assembled request (bearer header redacted), HTTP status, elapsed time, browser-visible response headers, and JSON/plain-text/empty response bodies.
- OAuth redirects use **Prepare browser URL**, then a new-tab link. Callbacks normally require a provider-issued code and matching state. Completing OAuth signs into the app in that tab; paste tokens into the explorer separately if needed.

These are real requests, not a bulk smoke test: mutations and logout have side effects.
Use development accounts and data. Cross-origin requests require compatible backend
CORS and page CSP settings; prefer serving the explorer from the backend itself.
When adding backend routes, update the operation catalog in [js/api-testing.js](js/api-testing.js)
and run `npm test` to check explorer route coverage and request/response behavior.

### Authentication
- `POST /api/v1/auth/login` - Login with email
- `POST /api/v1/auth/verify-otp` - Verify OTP
- `GET /api/v1/users/profile` - Get user profile

### Chit Management
- `GET /api/v1/chits` - Get user's chits
- `POST /api/v1/chits` - Create new chit
- `GET /api/v1/chits/{id}` - Get chit details
- `POST /api/v1/chits/{id}/invite` - Invite member
- `POST /api/v1/chits/{id}/join` - Join chit

## Development

### UX Regression Checks

From this directory:

```bash
npm ci
npx playwright install chromium
# On Linux, if browser system libraries are missing:
# npx playwright install-deps chromium
npm test
```

The tests start their own local server and check six viewport widths, combined
search/status filters, contribution estimates, submission feedback, keyboard
switches, and unavailable API states. They use demo data and do not require a
running backend.

### Adding New Features

1. **New Pages**: Add HTML templates and corresponding JavaScript handlers
2. **API Endpoints**: Extend the API client in `js/api.js`
3. **UI Components**: Add reusable components in the appropriate JS files
4. **Styling**: Use the existing CSS utility classes or add new ones

### Code Organization

- **Modular JavaScript**: Each feature has its own module
- **Consistent Styling**: Utility-first CSS approach
- **Error Handling**: Centralized error handling and user feedback
- **Responsive Design**: Mobile-first approach

## Browser Support

- Chrome 80+
- Firefox 75+
- Safari 13+
- Edge 80+

## Production Deployment

For production deployment:

1. **Serve with a proper web server** (Nginx, Apache, etc.)
2. **Update API configuration** to point to production backend
3. **Implement proper HTTPS**
4. **Add CSP headers** for security
5. **Minify and bundle assets**

## Security Considerations

- API tokens are stored in localStorage (consider upgrading to httpOnly cookies for production)
- CORS is configured in the backend
- Input validation on both client and server
- XSS protection through proper escaping

## Contributing

1. Follow the existing code style
2. Add comments for complex logic
3. Test on multiple browsers
4. Ensure responsive design works on all screen sizes