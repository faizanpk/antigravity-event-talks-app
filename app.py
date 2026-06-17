import os
import re
import time
import logging
import requests
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

# Set up logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = Flask(__name__)

# XML feed configuration
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_DURATION_SEC = 300  # 5 minutes cache

# Global in-memory cache
_feed_cache = {
    "data": None,
    "last_fetched": 0
}

def clean_html_content(content):
    """
    Cleans and standardizes the HTML content string to ensure safe rendering
    and clean styling.
    """
    if not content:
        return ""
    # Ensure links open in a new tab
    content = re.sub(r'<a\s+(?!.*?target=)', r'<a target="_blank" rel="noopener noreferrer" ', content)
    return content.strip()

def parse_xml_feed(xml_content):
    """
    Parses the BigQuery release notes Atom feed and splits each entry into
    individual category-based release note items.
    """
    root = ET.fromstring(xml_content)
    
    # Extract namespace if present (usually '{http://www.w3.org/2005/Atom}')
    ns = ""
    if root.tag.startswith("{"):
        ns = root.tag.split("}")[0] + "}"
        
    entries = root.findall(f"{ns}entry")
    release_items = []
    
    for entry_idx, entry in enumerate(entries):
        title = entry.find(f"{ns}title")
        title_text = title.text.strip() if title is not None and title.text else "Unknown Date"
        
        updated = entry.find(f"{ns}updated")
        updated_text = updated.text.strip() if updated is not None and updated.text else ""
        # Format updated_text to YYYY-MM-DD
        iso_date = updated_text[:10] if len(updated_text) >= 10 else ""
        
        link_elem = entry.find(f"{ns}link")
        link = link_elem.attrib.get('href', '') if link_elem is not None else ''
        
        content_elem = entry.find(f"{ns}content")
        content_text = content_elem.text if content_elem is not None else ""
        
        # Parse content: split into items based on <h3> tags
        h3_matches = list(re.finditer(r'<h3[^>]*>(.*?)</h3>', content_text, re.IGNORECASE))
        
        if not h3_matches:
            # If no <h3> subheadings are found, treat the whole content as one general item
            release_items.append({
                "id": f"item-{entry_idx}-0",
                "date": title_text,
                "updated": iso_date,
                "category": "General",
                "content": clean_html_content(content_text),
                "link": link
            })
        else:
            for i, match in enumerate(h3_matches):
                category = match.group(1).strip()
                start_pos = match.end()
                # Content extends to the next h3 tag or the end of the text
                end_pos = h3_matches[i+1].start() if i + 1 < len(h3_matches) else len(content_text)
                item_content = content_text[start_pos:end_pos].strip()
                
                # Standardize category text (e.g. capitalize first letter)
                category_formatted = category.capitalize()
                
                release_items.append({
                    "id": f"item-{entry_idx}-{i}",
                    "date": title_text,
                    "updated": iso_date,
                    "category": category_formatted,
                    "content": clean_html_content(item_content),
                    "link": link
                })
                
    return release_items

def get_release_notes(force_refresh=False):
    """
    Retrieves the release notes, utilizing an in-memory cache unless expired
    or force_refresh is True.
    """
    current_time = time.time()
    
    # Check cache validity
    if not force_refresh and _feed_cache["data"] and (current_time - _feed_cache["last_fetched"] < CACHE_DURATION_SEC):
        logger.info("Serving release notes from memory cache.")
        return _feed_cache["data"], False

    logger.info(f"Fetching release notes from {FEED_URL}...")
    try:
        response = requests.get(FEED_URL, timeout=10)
        response.raise_for_status()
        
        items = parse_xml_feed(response.content)
        
        # Update cache
        _feed_cache["data"] = items
        _feed_cache["last_fetched"] = current_time
        logger.info("Successfully fetched and cached release notes.")
        return items, True
        
    except Exception as e:
        logger.error(f"Error fetching release notes: {e}")
        # Return cache as fallback if available, even if expired
        if _feed_cache["data"]:
            logger.warning("Returning expired cache as fallback due to fetch failure.")
            return _feed_cache["data"], False
        raise e

@app.route('/')
def home():
    """Renders the single-page application dashboard."""
    return render_template('index.html')

@app.route('/api/releases')
def api_releases():
    """API endpoint providing the release notes data."""
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        items, fetched_new = get_release_notes(force_refresh=force_refresh)
        return jsonify({
            "success": True,
            "count": len(items),
            "fetched_new": fetched_new,
            "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(_feed_cache["last_fetched"])),
            "releases": items
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e),
            "message": "Failed to retrieve release notes feed."
        }), 500

if __name__ == '__main__':
    # Use environment-based configuration for port & host
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=True)
