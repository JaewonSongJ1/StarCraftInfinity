using System;

namespace ScxTool;

// The VCOD section every StarCraft map carries: a 1024-byte seed table and 16 opcodes that the game
// runs to check the map. It is the same in every map (official maps and editor-made maps alike).
// StarCraft refuses a map whose VCOD does not verify, so generated maps and missions use this one.
// It is format data, not artwork, music or a map.
public static class Vcod
{
    public const int Length = 1040;

    private static readonly byte[] StandardBytes = Convert.FromBase64String(
        "NBnKd5ncaHEKYL/Dp+d1px8pfabXsDq7zDEk7RdMEwtlIKK3kb0Ya43DXd3ietU39llk1GOaEg9DXC5G43T4KghqNwY39tY7DpRj" +
        "FkVnXOzXe/e3GvzUnnP6P4wuwOEP0XQJB5XjZNd1Fmh0madP2tUgGB/n5qC+prbjH8oM73Ax1RoxTbgkNeP4x33hGlje9AUnQ7qs" +
        "2wfcab4KqI/sSddYFj/l28GKQc/ABZ3KHHKisV+lxCNwm4QE4RSAe5Da+ttpBqPzD0C+887U48nL11pAATTyaBT4OI7FGv7WPUtT" +
        "BQX6NBBFjt2Raf6v4O7w80h+3Z+t3HVieqzlMRtiZyDNNk3gmCF0+wl5cTZnzX93X9Y8oqKmxhrjzmpOzalshrqdO7X0dv34RPC8" +
        "LuluKSMlL2sIqydEehLMme3c8nXFPDh+9xwbxdEtlGUGyUjdvjItrLXJMoFmStg0NT8V37Lu67YE9k2WNUKUnGKK02FSqHtv3GH8" +
        "9GwULf6Z6qQK6Nn+E9BIRFmAZvPjNNmNGRbXY/4wGH46m40PsRLw9YwKeFjbPmO4jDqq8443ihouXDH57+Nt436bvT4TxkTAubw6" +
        "2pCkrbB0+FcniUfmPzfkQnla30ON7rQKSeg8w4gaiAFrdorD/aMWek5Wp3/LugJeHOywucl2HoKxOT7JV8UZJDhMXS9UuG9dV44w" +
        "oQpSbRhxXhMGw1kf3D5i3Nq16xuRlfmnkdXaM1POa/UAcAF/2O7owArxzmPrttN478ylql28pJar8tJh/+qaqGrtor0+7WE5wYKS" +
        "FjYjsbCgJOUFm6eqDRKbM4OSINolsOz8JNA4I/yV8nSAc+UZl1B9REWTRNuirR1pRBTu5yx/h/84njLxTbwp2kInJv7B0iup9kJ6" +
        "DsvofNEPW+xWabdhMbRt+SVANHlt+lOnC/qkgs7DRUlhDUUsjyhJYPfzfckeD9CJwSZS+NNNjzUUup1fCwepSgD3IiYvPmf7H6Gc" +
        "EcZpT11mWDQVkGzlVEavX2PWigyV370N5K+/QEBMo/ZRcSntJviFKCLVv77P+ijFf1G4BmMH7L2PKfpVfnEaQDJm6NTendRe/JN6" +
        "PdU7zXUugApPdIcbzI/qmqnbfBZT5e+reMFupHKJWpgscFD7od8fa7fZRAeAglb9v8CDDknQWx5oag6awgsvjkOg4ZkM9rLgehxe" +
        "LMigRTwL6YisuZbGdK6DKrsT+mXrTx+msIqK4YHpuLnVVRVORfKtmz7CNX5fki5ytltoI27GRQ7pO4fU9EHA46gFRL7kD4oTGsQ3" +
        "9FpAVe+deR1LSnk6nHaFN8yCPQ+2YKaTfr1cwsRyx3+QTRuWEBMFaGg1wHv/RoVDKgEEBQYCAQUCAAMHBwUEBgM=");

    /// <summary>A fresh copy of the standard VCOD section (1040 bytes).</summary>
    public static byte[] Standard() => (byte[])StandardBytes.Clone();
}
