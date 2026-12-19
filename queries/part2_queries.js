// Usage: mongosh "$MONGO_URI" --file queries/part2_queries.js
// Local Docker: docker exec -i mongo_spotify mongosh --quiet --file /dev/stdin < queries/part2_queries.js

db = db.getSiblingDB('spotify');

const show = (rows) => rows.forEach((row) => print(JSON.stringify(row)));

// The same track_id can be stored in several genres (one document per genre).
// Lists below are de-duplicated by track_id and keep the genres in an array.
const distinctTracks = (filter, fields, limit) => [
  { $match: filter },
  {
    $group: {
      _id: '$track_id',
      track_name: { $first: '$track_name' },
      artists: { $first: '$artists' },
      popularity: { $first: '$popularity' },
      genres: { $addToSet: '$track_genre' },
      ...fields,
    },
  },
  { $sort: { popularity: -1, track_name: 1 } },
  { $limit: limit },
];

// ---------------------------------------------------------------
// Task 1. Party tracks: danceability > 0.7, energy > 0.7, 3-5 minutes
// ---------------------------------------------------------------
const partyFilter = {
  'audio_features.danceability': { $gt: 0.7 },
  'audio_features.energy': { $gt: 0.7 },
  duration_ms: { $gte: 180000, $lte: 300000 },
};

print('--- Task 1: party tracks');
print('Matching documents: ' + db.tracks.countDocuments(partyFilter));
print('Distinct tracks: ' + db.tracks.distinct('track_id', partyFilter).length);
show(
  db.tracks
    .aggregate([
      ...distinctTracks(partyFilter, {
        duration_sec: { $first: '$duration_sec' },
        danceability: { $first: '$audio_features.danceability' },
        energy: { $first: '$audio_features.energy' },
      }, 10),
      { $project: { _id: 0, track_name: 1, artists: 1, popularity: 1, duration_sec: 1, danceability: 1, energy: 1 } },
    ])
    .toArray()
);

// ---------------------------------------------------------------
// Task 2. Artists with at least 3 tracks and minimum popularity >= 60
// The same track_id can appear in several genres, so tracks are de-duplicated
// per (artist, track_id) first, otherwise the track count is inflated.
// ---------------------------------------------------------------
print('--- Task 2: artists whose tracks are all popular');
show(
  db.tracks
    .aggregate([
      { $unwind: '$artists' },
      {
        $group: {
          _id: { artist: '$artists', track_id: '$track_id' },
          popularity: { $max: '$popularity' },
        },
      },
      {
        $group: {
          _id: '$_id.artist',
          tracks_count: { $sum: 1 },
          min_popularity: { $min: '$popularity' },
          avg_popularity: { $avg: '$popularity' },
        },
      },
      { $match: { tracks_count: { $gte: 3 }, min_popularity: { $gte: 60 } } },
      { $sort: { avg_popularity: -1, tracks_count: -1, _id: 1 } },
      { $limit: 20 },
      {
        $project: {
          _id: 0,
          artist: '$_id',
          tracks_count: 1,
          min_popularity: 1,
          avg_popularity: { $round: ['$avg_popularity', 1] },
        },
      },
    ])
    .toArray()
);

// ---------------------------------------------------------------
// Task 3. Tracks with an unusually high tempo for their genre:
// tempo > mean(genre) + 2 * stdDevPop(genre)
// ---------------------------------------------------------------
print('--- Task 3: tempo outliers per genre');
const outliers = db.tracks
  .aggregate([
    {
      $group: {
        _id: '$track_genre',
        avg_tempo: { $avg: '$audio_features.tempo' },
        std_tempo: { $stdDevPop: '$audio_features.tempo' },
        tracks: {
          $push: {
            _id: '$_id',
            track_name: '$track_name',
            popularity: '$popularity',
            artists: '$artists',
            audio_features: { tempo: '$audio_features.tempo' },
          },
        },
      },
    },
    {
      $addFields: {
        outlier_threshold: { $add: ['$avg_tempo', { $multiply: [2, '$std_tempo'] }] },
      },
    },
    {
      $project: {
        _id: 0,
        genre: '$_id',
        avg_tempo: { $round: ['$avg_tempo', 1] },
        outlier_threshold: { $round: ['$outlier_threshold', 1] },
        outlier_tracks: {
          $filter: {
            input: '$tracks',
            as: 't',
            cond: { $gt: ['$$t.audio_features.tempo', '$outlier_threshold'] },
          },
        },
      },
    },
    { $match: { 'outlier_tracks.0': { $exists: true } } },
    { $sort: { genre: 1 } },
  ])
  .toArray();

print('Genres with at least one outlier: ' + outliers.length + ' of ' + db.tracks.distinct('track_genre').length);
print('Outlier tracks in total: ' + outliers.reduce((sum, g) => sum + g.outlier_tracks.length, 0));
print('Five genres with the most outliers (genre, avg_tempo, threshold, outliers):');
show(
  outliers
    .map((g) => ({ genre: g.genre, avg_tempo: g.avg_tempo, outlier_threshold: g.outlier_threshold, outliers: g.outlier_tracks.length }))
    .sort((a, b) => b.outliers - a.outliers)
    .slice(0, 5)
);
print('Full document for the "acoustic" genre (first 3 outlier tracks):');
const acoustic = outliers.find((g) => g.genre === 'acoustic');
printjson({ ...acoustic, outlier_tracks: acoustic.outlier_tracks.slice(0, 3) });

// ---------------------------------------------------------------
// Task 4. Quiet background tracks for work
// ---------------------------------------------------------------
const backgroundFilter = {
  'audio_features.loudness': { $lt: -10 },
  'audio_features.speechiness': { $lt: 0.1 },
  'audio_features.instrumentalness': { $gt: 0.5 },
  explicit: false,
};

print('--- Task 4: background tracks');
print('Matching documents: ' + db.tracks.countDocuments(backgroundFilter));
print('Distinct tracks: ' + db.tracks.distinct('track_id', backgroundFilter).length);
show(
  db.tracks
    .aggregate([
      ...distinctTracks(backgroundFilter, {
        loudness: { $first: '$audio_features.loudness' },
        speechiness: { $first: '$audio_features.speechiness' },
        instrumentalness: { $first: '$audio_features.instrumentalness' },
      }, 10),
      { $project: { _id: 0, track_name: 1, artists: 1, genres: 1, popularity: 1, loudness: 1, speechiness: 1, instrumentalness: 1 } },
    ])
    .toArray()
);
