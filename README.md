# BigQuery Release Pulse

An interactive, premium single-page web dashboard built with Python Flask and plain vanilla HTML, CSS, and JavaScript. It fetches, parses, and formats Google Cloud's BigQuery release notes XML feed in real time.

## Features

- **Split-Screen Dashboard Layout**: Beautiful dashboard with key metrics for release types (Features, Announcements, Issues & Fixes).
- **Interactive Release Timeline**: Categorized and color-coded timeline grouped by publish dates.
- **Robust Searching & Filtering**:
  - Real-time instant text search.
  - Multi-select category pills (e.g., Feature, Announcement, Issue, Deprecated, Fixed).
  - Date range filters (Start/End date).
- **Personalized Bookmarks**: Star releases to save them. State is persisted in your browser's `localStorage`.
- **Search Term Highlighting**: Dynamic highlighting of matching terms in the timelines and details view using a robust DOM text-traversal algorithm (without breaking HTML markup).
- **Deep Linking / Sharing**: Generate direct deep links (`#item-x-y`) to individual releases. Loading the page with a hash auto-scrolls to, highlights, and previews the matching item.
- **Flexible Exporting**: Export the filtered set of release notes to standard **JSON** or **CSV** formats instantly.
- **Smart Server Caching**: In-memory caching on the Flask server for 5 minutes prevents rate limits, with a manual "Sync Feed" option to force refetch from Google Cloud.

## Getting Started

### Prerequisites

Make sure you have Python 3 installed.

### Installation

1. Navigate to the project folder:
   ```bash
   cd bq-releases-notes
   ```

2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

### Running the Server

1. Start the Flask application:
   ```bash
   python app.py
   ```

2. Open your web browser and navigate to:
   ```
   http://127.0.0.1:5000
   ```

## Project Structure

```
bq-releases-notes/
├── app.py                 # Flask server, Atom feed parsing & caching logic
├── requirements.txt       # Project dependencies
├── README.md              # Instructions and details
├── templates/
│   └── index.html         # HTML layout, sidebar filters & details drawer
└── static/
    ├── css/
    │   └── style.css      # Core theme, variables, custom scrollbar, animations
    └── js/
        └── app.js         # State, event bindings, highlighting & timeline renderers
```
