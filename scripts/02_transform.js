// Usage: mongosh "$MONGO_URI" --file scripts/02_transform.js
// Local Docker: docker exec -i mongo_spotify mongosh --quiet < scripts/02_transform.js

db = db.getSiblingDB('spotify');
db.tracks.drop();

db.tracks_raw.aggregate([
  // 1. keep only the fields we need; the raw artists string is renamed to artists_raw
  {
    $project: {
      _id: 0,
      track_id: 1,
      track_name: 1,
      album_name: 1,
      explicit: 1,
      popularity: 1,
      duration_ms: 1,
      track_genre: 1,
      danceability: 1,
      energy: 1,
      loudness: 1,
      speechiness: 1,
      acousticness: 1,
      instrumentalness: 1,
      liveness: 1,
      valence: 1,
      tempo: 1,
      key: 1,
      mode: 1,
      time_signature: 1,
      artists_raw: '$artists',
    },
  },

  // 2. "Drake; Future" -> ["Drake", "Future"]
  {
    $addFields: {
      artists: {
        $map: {
          input: { $split: ['$artists_raw', ';'] },
          as: 'artist',
          in: { $trim: { input: '$$artist' } },
        },
      },
    },
  },

  // 3. nested audio_features object and computed fields
  {
    $addFields: {
      audio_features: {
        danceability: '$danceability',
        energy: '$energy',
        loudness: '$loudness',
        speechiness: '$speechiness',
        acousticness: '$acousticness',
        instrumentalness: '$instrumentalness',
        liveness: '$liveness',
        valence: '$valence',
        tempo: '$tempo',
        key: '$key',
        mode: '$mode',
        time_signature: '$time_signature',
      },
      duration_sec: { $round: [{ $divide: ['$duration_ms', 1000] }, 1] },
      popularity_tier: {
        $switch: {
          branches: [
            { case: { $gte: ['$popularity', 70] }, then: 'high' },
            { case: { $gte: ['$popularity', 40] }, then: 'medium' },
          ],
          default: 'low',
        },
      },
    },
  },

  // 4. drop the flat copies
  {
    $unset: [
      'artists_raw', 'danceability', 'energy', 'loudness',
      'speechiness', 'acousticness', 'instrumentalness',
      'liveness', 'valence', 'tempo', 'key', 'mode', 'time_signature',
    ],
  },

  // 5. write the result into the tracks collection
  { $out: 'tracks' },
]);

print('Transformation finished.');
print('Documents in tracks: ' + db.tracks.countDocuments());
print('Sample document:');
printjson(db.tracks.findOne());
print('Documents per popularity_tier:');
printjson(db.tracks.aggregate([
  { $group: { _id: '$popularity_tier', count: { $sum: 1 } } },
  { $sort: { _id: 1 } },
]).toArray());
