import os
import pandas as pd
from pymongo import MongoClient
from tqdm import tqdm
from dotenv import load_dotenv

load_dotenv()

MONGO_URI = os.environ['MONGO_URI']
DB_NAME = 'spotify'
CSV_PATH = 'dataset.csv'
BATCH_SIZE = 1000

INT_COLUMNS = ['popularity', 'duration_ms', 'key', 'mode', 'time_signature']
FLOAT_COLUMNS = [
  'danceability', 'energy', 'loudness', 'speechiness',
  'acousticness', 'instrumentalness', 'liveness',
  'valence', 'tempo',
]

client = MongoClient(MONGO_URI)
db = client[DB_NAME]

# drop first so the script can be re-run safely
db['tracks_raw'].drop()

df = pd.read_csv(CSV_PATH)
print(f'Loading {len(df)} tracks...')

# the CSV starts with an unnamed row-number column
df = df.loc[:, ~df.columns.str.startswith('Unnamed')]

df['explicit'] = df['explicit'].astype(bool)
df[INT_COLUMNS] = df[INT_COLUMNS].astype(int)
df[FLOAT_COLUMNS] = df[FLOAT_COLUMNS].astype(float)

# drop rows without an artist or a track name
missing = df['artists'].isna() | df['track_name'].isna()
print(f'Skipping {int(missing.sum())} rows without artist or track name')
records = df[~missing].to_dict('records')

# insert in batches, one insert_many for 114k documents is too heavy
for start in tqdm(range(0, len(records), BATCH_SIZE)):
  db['tracks_raw'].insert_many(records[start:start + BATCH_SIZE])

print(f'Documents loaded: {db["tracks_raw"].count_documents({})}')
print('Sample document:')
print(db['tracks_raw'].find_one())
