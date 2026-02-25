const { open } = require("sqlite");
const sqlite3 = require("sqlite3");
const path = require("path");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const express = require("express");

const SECRET_KEY = "NDBHJDSJHBSJHSVJHSJKCKMsjdhcjsdchjk";

const app = express();

app.use(express.json());

const dbPath = path.join(__dirname, "twitterClone.db");
let db = null;

const initializeDbAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    });
    app.listen(3000, () =>
      console.log("The server is listening on port: 3000")
    );
  } catch (err) {
    console.log(`DB Error: ${err.message}`);
    process.exit(1);
  }
};

initializeDbAndServer();

app.post("/register/", async (req, res) => {
  const { username, password, name, gender } = req.body;
  const getQuery = `SELECT * FROM user WHERE username = ?`;
  const existedUser = await db.get(getQuery, [username]);
  if (existedUser !== undefined) {
    res.status(400);
    res.send("User already exists");
  } else if (password?.length < 6) {
    res.status(400);
    res.send("Password is too short");
  } else {
    const hashedPassword = await bcrypt.hash(password, 10);
    const createQuery = `INSERT INTO user (name, username, password, gender) VALUES (?, ?, ?, ?)`;
    await db.run(createQuery, [name, username, hashedPassword, gender]);
    res.send("User created successfully");
  }
});

app.post("/login/", async (req, res) => {
  const { username, password } = req.body;
  const getQuery = `SELECT * FROM user WHERE username = ?`;
  const existedUser = await db.get(getQuery, [username]);
  if (existedUser === undefined) {
    res.status(400);
    res.send("Invalid user");
  } else {
    const isPasswordMatched = await bcrypt.compare(
      password,
      existedUser.password
    );
    if (isPasswordMatched) {
      const token = jwt.sign({ username }, SECRET_KEY);
      res.send({ jwtToken: token });
    } else {
      res.status(400);
      res.send("Invalid password");
    }
  }
});

const authMiddleware = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  let token;
  if (authHeader) {
    token = authHeader.split(" ")[1];
  }
  if (!token) {
    res.status(401);
    res.send("Invalid JWT Token");
  } else {
    jwt.verify(token, SECRET_KEY, function (err, payload) {
      if (err) {
        res.status(401);
        res.send("Invalid JWT Token");
      } else {
        console.log("payload", payload);
        req.username = payload.username;
        next();
      }
    });
  }
};

app.get("/user/tweets/feed/", authMiddleware, async (req, res) => {
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log(user);
  const getTweetsQuery = `
        SELECT 
            u.username as username,
            t.tweet as tweet,
            t.date_time as dateTime
        FROM 
            user u INNER JOIN follower f
            ON u.user_id = f.following_user_id
            INNER JOIN tweet t
            ON u.user_id = t.user_id
        WHERE f.follower_user_id = ?
        ORDER BY dateTime desc
        LIMIT 4
    `;
  const tweets = await db.all(getTweetsQuery, [user.user_id]);
  res.send(tweets);
});

app.get("/user/following/", authMiddleware, async (req, res) => {
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  const getFollowingsQuery = `
        SELECT
            distinct u.name as name
        FROM 
            user u INNER JOIN follower f
            ON u.user_id = f.following_user_id
        WHERE f.follower_user_id = ?
    `;
  const followings = await db.all(getFollowingsQuery, [user.user_id]);
  res.send(followings);
});

app.get("/user/followers/", authMiddleware, async (req, res) => {
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  const getFollowersQuery = `
        SELECT
            distinct u.name as name
        FROM 
            user u INNER JOIN follower f
            ON u.user_id = f.follower_user_id
        WHERE f.following_user_id = ?
    `;
  const followings = await db.all(getFollowersQuery, [user.user_id]);
  res.send(followings);
});

app.get("/tweets/:tweetId/", authMiddleware, async (req, res) => {
  const { tweetId } = req.params;
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  const getTweetsOfUserFollowing = `
        SELECT 
            t.tweet as tweet,
            COUNT(l.like_id) as likes,
            COUNT(r.reply) as replies,
            t.date_time as dateTime
        FROM
            tweet t INNER JOIN follower f
            ON t.user_id = f.following_user_id
            LEFT JOIN reply r
            ON t.tweet_id = r.tweet_id
            LEFT JOIN like l
            ON t.tweet_id = l.tweet_id
        WHERE 
            t.tweet_id = ? AND f.follower_user_id = ?
        GROUP BY t.tweet
    `;
  const getTweets = await db.get(getTweetsOfUserFollowing, [
    tweetId,
    user.user_id,
  ]);
  if (!getTweets) {
    res.status(401);
    res.send("Invalid Request");
  } else {
    res.send(getTweets);
  }
});

app.get("/tweets/:tweetId/likes/", authMiddleware, async (req, res) => {
  const { username } = req;
  const { tweetId } = req.params;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log("user", user);
  const getUsersWhoLikedForFollowingOnesTweet = `
        SELECT 
            u.username as username
        FROM 
            (tweet t INNER JOIN follower f
            ON t.user_id = f.following_user_id) t1
            INNER JOIN like l
            ON t1.tweet_id = l.tweet_id
            INNER JOIN user u
            ON l.user_id = u.user_id
        WHERE
            t.tweet_id = ? AND f.follower_user_id = ?
    `;
  const users = await db.all(getUsersWhoLikedForFollowingOnesTweet, [
    tweetId,
    user.user_id,
  ]);
  if (users.length === 0) {
    res.status(401);
    res.send("Invalid Request");
  } else {
    res.send({ likes: users.map((each) => each.username) });
  }
});

app.get("/tweets/:tweetId/replies/", authMiddleware, async (req, res) => {
  const { username } = req;
  const { tweetId } = req.params;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log("user", user);
  const getRepliesForTweetOfFollowingOnes = `
    SELECT 
        u.name as name,
        r.reply as reply
    FROM
        (tweet t INNER JOIN follower f
        ON t.user_id = f.following_user_id) t1
        INNER JOIN reply r
        ON t1.tweet_id = r.tweet_id
        INNER JOIN user u
        ON r.user_id = u.user_id
    WHERE 
        t.tweet_id = ? AND f.follower_user_id = ?
  `;
  const replies = await db.all(getRepliesForTweetOfFollowingOnes, [
    tweetId,
    user.user_id,
  ]);
  if (replies.length === 0) {
    res.status(401);
    res.send("Invalid Request");
  } else {
    res.send({ replies: replies });
  }
});

app.get("/user/tweets/", authMiddleware, async (req, res) => {
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log("user", user);
  const getMyTweets = `
    SELECT 
        t.tweet as tweet,
        COUNT(l.like_id) as likes,
        COUNT(r.reply) as replies,
        t.date_time as dateTime
    FROM 
        tweet t LEFT JOIN like l
        ON t.tweet_id = l.tweet_id
        LEFT JOIN reply r
        ON t.tweet_id = r.tweet_id
    WHERE 
        t.user_id = ?
    GROUP BY t.tweet
  `;
  const tweets = await db.all(getMyTweets, [user.user_id]);
  res.send(tweets);
});

app.post("/user/tweets/", authMiddleware, async (req, res) => {
  const { tweet } = req.body;
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log("user", user);
  const createTweet = `
        INSERT INTO
            tweet (tweet, user_id, date_time)
        VALUES
            (?, ?, ?)
    `;
  const currentDateTime = new Date();
  await db.run(createTweet, [
    tweet,
    user.user_id,
    `${currentDateTime.getFullYear()}-${
      currentDateTime.getMonth() + 1
    }-${currentDateTime.getDate()} ${currentDateTime.getHours()}-${currentDateTime.getMinutes()}-${currentDateTime.getSeconds()}`,
  ]);
  res.send("Created a Tweet");
});

app.delete("/tweets/:tweetId/", authMiddleware, async (req, res) => {
  const { tweetId } = req.params;
  const { username } = req;
  const getUserQuery = `SELECT * FROM user WHERE username = ?`;
  const user = await db.get(getUserQuery, [username]);
  console.log("user", user);
  const getTweetIds = `SELECT tweet_id as tweetId FROM tweet WHERE user_id = ?`;
  const tweetIds = await db.all(getTweetIds, [user.user_id]);
  console.log(tweetIds);
  if (!tweetIds.includes(tweetId)) {
    res.status(401);
    return res.send("Invalid Request");
  }
  const deleteTweet = `DELETE FROM tweet WHERE tweet_id = ? AND user_id = ?`;
  await db.run(deleteTweet, [tweetId, user.user_id]);
  res.send("Tweet Removed");
});

module.exports = app;
