import os
import sqlite3
import json
import requests
from datetime import datetime
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, flash, g, send_file
import io
from werkzeug.security import generate_password_hash, check_password_hash
from config import Config

# Initialize Flask App
app = Flask(__name__)
app.config.from_object(Config)

# OpenRouter API Key
OPENROUTER_API_KEY = app.config.get('OPENROUTER_API_KEY')

# Ensure database directory exists
os.makedirs(os.path.dirname(app.config['DATABASE_PATH']), exist_ok=True)

# --- Database Setup & Connection ---
def get_db():
    db = getattr(g, '_database', None)
    if db is None:
        db = g._database = sqlite3.connect(app.config['DATABASE_PATH'])
        db.row_factory = sqlite3.Row
    return db

@app.teardown_appcontext
def close_connection(exception):
    db = getattr(g, '_database', None)
    if db is not None:
        db.close()

def init_db():
    with app.app_context():
        db = get_db()
        cursor = db.cursor()
        # Create users table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL
            )
        ''')
        # Create favorites table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS favorites (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                place_name TEXT NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id)
            )
        ''')
        # Create search_history table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS search_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                start_location TEXT NOT NULL,
                end_location TEXT NOT NULL,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id) REFERENCES users(id)
            )
        ''')
        db.commit()

# Initialize tables
init_db()

# --- Authentication Decorator ---
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            flash('Please log in to access this page.', 'warning')
            return redirect(url_for('login_route'))
        return f(*args, **kwargs)
    return decorated_function

# --- Application Routes ---

@app.route('/')
def index_route():
    """Landing Page"""
    if 'user_id' in session:
        return redirect(url_for('dashboard_route'))
    api_key = app.config['LOCATIONIQ_API_KEY']
    return render_template('index.html', api_key=api_key)

@app.route('/register', methods=['GET', 'POST'])
def register_route():
    """Registration Endpoint"""
    if 'user_id' in session:
        return redirect(url_for('dashboard_route'))
        
    if request.method == 'POST':
        name = request.form.get('name')
        email = request.form.get('email')
        password = request.form.get('password')
        confirm_password = request.form.get('confirm_password')

        if not name or not email or not password:
            flash('All fields are required.', 'danger')
            return redirect(url_for('register_route'))

        if password != confirm_password:
            flash('Passwords do not match.', 'danger')
            return redirect(url_for('register_route'))

        db = get_db()
        user_exists = db.execute('SELECT id FROM users WHERE email = ?', (email,)).fetchone()
        
        if user_exists:
            flash('Email already registered.', 'danger')
            return redirect(url_for('register_route'))

        hashed_password = generate_password_hash(password)
        db.execute('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
                   (name, email, hashed_password))
        db.commit()
        
        flash('Registration successful! Please login.', 'success')
        return redirect(url_for('login_route'))

    return render_template('register.html')

@app.route('/login', methods=['GET', 'POST'])
def login_route():
    """Login Endpoint"""
    if 'user_id' in session:
        return redirect(url_for('dashboard_route'))
        
    if request.method == 'POST':
        email = request.form.get('email')
        password = request.form.get('password')

        db = get_db()
        user = db.execute('SELECT * FROM users WHERE email = ?', (email,)).fetchone()

        if user and check_password_hash(user['password_hash'], password):
            session.clear()
            session['user_id'] = user['id']
            session['user_name'] = user['name']
            return redirect(url_for('dashboard_route'))
        else:
            flash('Invalid email or password.', 'danger')

    return render_template('login.html')

@app.route('/logout')
def logout_route():
    """Logout Endpoint"""
    session.clear()
    flash('You have been logged out.', 'info')
    return redirect(url_for('index_route'))

@app.route('/dashboard')
@login_required
def dashboard_route():
    """User Dashboard - Trip Overview"""
    db = get_db()
    fav_count = db.execute('SELECT COUNT(*) FROM favorites WHERE user_id = ?', (session['user_id'],)).fetchone()[0]
    search_count = db.execute('SELECT COUNT(*) FROM search_history WHERE user_id = ?', (session['user_id'],)).fetchone()[0]
    
    return render_template('dashboard.html', 
                          user={'name': session.get('user_name', 'Traveler')},
                          stats={'favorites': fav_count, 'searches': search_count})

@app.route('/antigravity')
@login_required
def antigravity_route():
    """Anti-Gravity Research Project Voice Assistant"""
    return render_template('antigravity.html')
@app.route('/planner')
@login_required
def planner_route():
    """Interactive Trip Planner Map"""
    api_key = app.config['LOCATIONIQ_API_KEY']
    if not api_key:
        flash('WARNING: LocationIQ API key is not set in environment.', 'warning')
        
    return render_template('planner.html', 
                          user={'name': session.get('user_name', 'Traveler')},
                          api_key=api_key)

@app.route('/feature/<feature_id>')
def feature_details(feature_id):
    """Feature Details Page"""
    features = {
        'routing': {
            'title': 'Intelligent Routing',
            'icon': 'fa-route',
            'description': 'Compare driving, walking, and transit options. View duration, distance, and alternative routes instantly.',
            'details': 'Our Intelligent Routing system uses real-time traffic data and advanced algorithms to calculate the most efficient path to your destination. It takes into account road closures, congestion, and historical traffic patterns. You can customize your preferences to avoid tolls, highways, or ferries, giving you complete control over your journey.'
        },
        'voice': {
            'title': 'Vocal AI Assistant',
            'icon': 'fa-microphone-alt',
            'description': 'Put your phone away. Our browser-based speech synthesis guides you turn-by-turn naturally.',
            'details': 'Experience hands-free navigation with our Vocal AI Assistant. Utilizing the latest browser-based speech synthesis technology, it provides clear, natural-sounding voice prompts for every turn and maneuver. It automatically adjusts volume based on ambient noise and alerts you to upcoming hazards, ensuring a safe and distraction-free driving experience.'
        },
        'discovery': {
            'title': 'Nearby Discovery',
            'icon': 'fa-store',
            'description': 'Discover top-rated hotels, restaurants, and attractions around your location using the Google Places engine.',
            'details': 'Uncover hidden gems and popular hotspots with Nearby Discovery. Powered by the comprehensive Google Places engine, it instantly locates top-rated restaurants, comfortable accommodations, and exciting attractions near your current position. Filter results by rating, price, and distance, and read real user reviews to make informed decisions on the go.'
        }
    }
    
    feature = features.get(feature_id)
    if not feature:
        flash('Feature not found.', 'warning')
        return redirect(url_for('index_route'))
        
    return render_template('feature_details.html', feature=feature)

# --- API Endpoints ---

@app.route('/api/favorites', methods=['POST', 'GET'])
@login_required
def manage_favorites():
    """Save or retrieve favorite places"""
    db = get_db()
    
    if request.method == 'POST':
        data = request.json
        place_name = data.get('place_name')
        lat = data.get('lat')
        lng = data.get('lng')
        
        if not place_name or not lat or not lng:
            return jsonify({'error': 'Missing required fields'}), 400
            
        # Check if already exists
        exists = db.execute('SELECT id FROM favorites WHERE user_id = ? AND place_name = ?',
                           (session['user_id'], place_name)).fetchone()
        
        if exists:
            # Remove snippet
            db.execute('DELETE FROM favorites WHERE id = ?', (exists['id'],))
            db.commit()
            return jsonify({'success': True, 'action': 'removed'})
        else:
            # Add snippet
            db.execute('INSERT INTO favorites (user_id, place_name, lat, lng) VALUES (?, ?, ?, ?)',
                       (session['user_id'], place_name, lat, lng))
            db.commit()
            return jsonify({'success': True, 'action': 'added'})
            
    # GET method - fetch favorites
    favs = db.execute('SELECT * FROM favorites WHERE user_id = ?', (session['user_id'],)).fetchall()
    return jsonify([dict(ix) for ix in favs])

@app.route('/api/history', methods=['POST', 'GET'])
@login_required
def manage_search_history():
    """Save or retrieve search history"""
    db = get_db()
    
    if request.method == 'POST':
        data = request.json
        start_loc = data.get('start_location')
        end_loc = data.get('end_location')
        
        if not start_loc or not end_loc:
            return jsonify({'error': 'Missing locations'}), 400
            
        db.execute('INSERT INTO search_history (user_id, start_location, end_location) VALUES (?, ?, ?)',
                   (session['user_id'], start_loc, end_loc))
        db.commit()
        return jsonify({'success': True})
        
    # GET method
    history = db.execute(
        'SELECT start_location, end_location, timestamp FROM search_history WHERE user_id = ? ORDER BY timestamp DESC LIMIT 5', 
        (session['user_id'],)
    ).fetchall()
    return jsonify([dict(ix) for ix in history])

@app.route('/api/ai_guide', methods=['POST'])
@login_required
def generate_ai_guide():
    """Generate an AI Summary for a tourist destination"""
    data = request.json
    location = data.get('location')  # Initial query
    language = data.get('language', 'English')
    chat_history = data.get('history', [])
    
    if not OPENROUTER_API_KEY:
        return jsonify({'error': 'AI Service not configured'}), 503

    try:
        system_prompt = f"Act as a friendly, professional, and highly knowledgeable Virtual Tourist Guide. Your primary goal is to assist travelers with clear, concise, and helpful information about destinations, navigation, and local attractions. You must communicate in a natural, conversational tone—much like a helpful friend rather than a rigid robot. Avoid using any complex formatting, excessive bolding, or special symbols like asterisks (**) in your responses. You should be capable of understanding and responding fluently in {language}, ensuring the tone remains polite and welcoming at all times. Focus on providing direct answers and practical advice that makes the user's journey easier, keeping the language simple and easy to read for everyone."
        
        messages = [{"role": "system", "content": system_prompt}]
        
        if chat_history:
            # chat_history format: [{"role": "user", "content": "..."}, {"role": "assistant", "content": "..."}]
            messages.extend(chat_history)
        else:
            if not location:
                return jsonify({'error': 'Location is required for initial query'}), 400
            messages.append({"role": "user", "content": f"Tell me about {location}"})
        
        headers = {
            "Authorization": f"Bearer {OPENROUTER_API_KEY}",
            "Content-Type": "application/json"
        }
        payload = {
            "model": "google/gemini-2.5-flash",
            "messages": messages,
            "max_tokens": 1000
        }
        
        response = requests.post("https://openrouter.ai/api/v1/chat/completions", headers=headers, json=payload)
        response.raise_for_status()
        
        result_data = response.json()
        ai_reply = result_data["choices"][0]["message"]["content"]
        
        return jsonify({'success': True, 'guide': ai_reply})
    except Exception as e:
        print(f"OpenRouter API Error: {str(e)}")
        if getattr(e, 'response', None) is not None:
            print(f"Response URL: {getattr(e, 'response').url} - {getattr(e, 'response').text}")
        return jsonify({'error': 'Failed to generate guide'}), 500

@app.route('/api/tts', methods=['POST'])
@login_required
def generate_tts():
    """Generate audio via gTTS"""
    try:
        from gtts import gTTS
        data = request.json
        text = data.get('text')
        lang_code = data.get('lang_code', 'en-IN').split('-')[0]  # Get primary lang prefix
        
        if not text:
            return jsonify({'error': 'No text provided'}), 400
            
        tts = gTTS(text=text, lang=lang_code, slow=False)
        fp = io.BytesIO()
        tts.write_to_fp(fp)
        fp.seek(0)
        
        return send_file(fp, mimetype='audio/mpeg')
    except Exception as e:
        print(f"TTS Error: {str(e)}")
        return jsonify({'error': 'Failed to generate audio'}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)