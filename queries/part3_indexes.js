// Usage: mongosh "$MONGO_URI" --file queries/part3_indexes.js
// Local Docker: docker exec -i mongo_spotify mongosh --quiet --file /dev/stdin < queries/part3_indexes.js

db = db.getSiblingDB('spotify');

// start from a clean state so the script can be re-run (only the default _id index stays)
db.tracks.dropIndexes();

// stages of the winning plan from the top to the leaf, e.g. "SORT > FETCH > IXSCAN(name)"
const planStages = (plan) => {
  const stages = [];
  let node = plan;

  while (node) {
    stages.push(node.stage === 'IXSCAN' ? `IXSCAN(${node.indexName})` : node.stage);
    node = node.inputStage || (node.inputStages ? node.inputStages[0] : null);
  }

  return stages.join(' > ');
};

const summary = (explained) => {
  const stats = explained.executionStats;

  return {
    plan: planStages(explained.queryPlanner.winningPlan),
    nReturned: stats.nReturned,
    totalKeysExamined: stats.totalKeysExamined,
    totalDocsExamined: stats.totalDocsExamined,
    executionTimeMillis: stats.executionTimeMillis,
  };
};

const report = (title, cursor) => {
  print(title);
  printjson(summary(cursor.explain('executionStats')));
};

// ---------------------------------------------------------------
// Task 1. find({track_genre: 'pop', danceability >= 0.7}).sort({popularity: -1})
// ---------------------------------------------------------------
const popQuery = () => db.tracks
  .find({ track_genre: 'pop', 'audio_features.danceability': { $gte: 0.7 } })
  .sort({ popularity: -1 });

report('--- Task 1: before any index', popQuery());

// equality (track_genre), then sort (popularity), then range (danceability): the ESR rule
db.tracks.createIndex(
  { track_genre: 1, popularity: -1, 'audio_features.danceability': 1 },
  { name: 'genre_popularity_danceability' }
);

report('--- Task 1: after genre_popularity_danceability (ESR)', popQuery());

// for comparison: equality + range without the sort field, the sort has to be done in memory
db.tracks.createIndex(
  { track_genre: 1, 'audio_features.danceability': 1 },
  { name: 'genre_danceability' }
);

report('--- Task 1: forced genre_danceability (E + R, no sort field)', popQuery().hint('genre_danceability'));
db.tracks.dropIndex('genre_danceability');

// ---------------------------------------------------------------
// Task 2. Compound index for background-music search
// ---------------------------------------------------------------
const workQuery = () => db.tracks.find({
  explicit: false,
  'audio_features.instrumentalness': { $gt: 0.5 },
  'audio_features.speechiness': { $lt: 0.1 },
});

report('--- Task 2: before the index', workQuery());

// equality field first, then the two range fields
db.tracks.createIndex(
  { explicit: 1, 'audio_features.instrumentalness': 1, 'audio_features.speechiness': 1 },
  { name: 'explicit_instrumentalness_speechiness' }
);

report('--- Task 2: after explicit_instrumentalness_speechiness', workQuery());

// ---------------------------------------------------------------
// Task 3 (optional). Is this query covered by the index from task 1?
// ---------------------------------------------------------------
const popularPop = { track_genre: 'pop', popularity: { $gte: 70 } };

report('--- Task 3: query as given (full documents are returned)', db.tracks.find(popularPop));

report(
  '--- Task 3: same filter, projection limited to indexed fields and _id excluded',
  db.tracks.find(popularPop, { _id: 0, track_genre: 1, popularity: 1 })
);

print('--- Indexes on tracks');
printjson(db.tracks.getIndexes().map((i) => ({ name: i.name, key: i.key })));
