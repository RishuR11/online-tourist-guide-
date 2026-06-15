# Implement AI Tourist Guide Feature

## Proposed Changes

### Component 1: UI Dashboard Additions
#### [MODIFY] [templates/planner.html](file:///c:/Users/Asus/OneDrive/Desktop/online-tourist-guide/templates/planner.html)
- Add a hidden container inside `#routeState` or right beneath the action bar to display the AI-generated tourist guide summary.
- The UI should have a nice, distinct look (perhaps using Gemini's purple/blue accent colors or a glassmorphic background) with an icon and a close button.

### Component 2: JavaScript Logic
#### [MODIFY] [static/js/script.js](file:///c:/Users/Asus/OneDrive/Desktop/online-tourist-guide/static/js/script.js)
- Update [showDestinationActions(latlng, placeName)](file:///c:/Users/Asus/OneDrive/Desktop/online-tourist-guide/static/js/script.js#397-436) to include a third button: "✨ AI Guide".
- Attach a click listener to this new button which:
  - Disables the button and shows a loading state (`<i class="fas fa-spinner fa-spin"></i> Generating...`).
  - Calls the backend endpoint `/api/ai_guide` using `fetch` with POST, passing `{"location": placeName}`.
  - Upon receiving the generated summary, displays it in the newly added UI container in [planner.html](file:///c:/Users/Asus/OneDrive/Desktop/online-tourist-guide/templates/planner.html).
  - Re-enables the button and changes its text to "✨ Guide Ready" or similar.

## Verification Plan
### Manual Verification
1. Login to the application.
2. Go to the "Plan Trip" dashboard.
3. Calculate a route anywhere (e.g., to "Varanasi Ghats").
4. Click the new "✨ AI Guide" button under the route summary.
5. Verify the button goes into a loading state while making the request.
6. Verify the 2-paragraph Gemini AI summary appears stylishly below the buttons.
